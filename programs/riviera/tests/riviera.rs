use anchor_lang::{prelude::Pubkey, AccountDeserialize, AnchorSerialize, InstructionData, ToAccountMetas};
use anchor_spl::associated_token::{get_associated_token_address_with_program_id, spl_associated_token_account};
use anchor_spl::token_2022::spl_token_2022;
use anchor_lang::solana_program::instruction::Instruction;
use litesvm::LiteSVM;
use riviera::constants::*;
use riviera::instructions::{SettleArgs, TableParams};
use riviera::state::{GlobalConfig, Profile, SeasonBoard, Seat, Shoe, Table};
use solana_keypair::Keypair;
use solana_message::{Message, VersionedMessage};
use solana_signer::Signer;
use solana_transaction::versioned::VersionedTransaction;

const SOL: u64 = 1_000_000_000;
const TOKEN_2022: Pubkey = spl_token_2022::ID;
const SYSTEM: Pubkey = anchor_lang::solana_program::system_program::ID;
const ORAO_TREASURY: &str = "9ZTHWWZDpB36UFe1vszf2KEpt83vwi27jDqtHQ7NSXyR";
const ORAO_NETWORK: &str = "5ER1oENnV4srxYdAynUfRzWeQCPQaqMiAp4VqyMbSqnK";

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &riviera::ID).0
}

fn sha(data: &[u8]) -> [u8; 32] {
    solana_sha256_hasher::hash(data).to_bytes()
}

struct Env {
    svm: LiteSVM,
    admin: Keypair,
    global: Pubkey,
    mint: Pubkey,
    vault: Pubkey,
    reserve: Pubkey,
}

impl Env {
    fn new() -> Self {
        let mut svm = LiteSVM::new();
        let so = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/riviera.so"));
        svm.add_program(riviera::ID, so).unwrap();
        svm.add_program(MPL_CORE_ID, include_bytes!("fixtures/mpl_core.so")).unwrap();
        svm.add_program(ORAO_VRF_ID, include_bytes!("fixtures/orao_vrf.so")).unwrap();
        let admin = Keypair::new();
        svm.airdrop(&admin.pubkey(), 100 * SOL).unwrap();
        let mut env = Env {
            svm,
            admin,
            global: pda(&[GLOBAL_SEED]),
            mint: pda(&[MINT_SEED]),
            vault: pda(&[VAULT_SEED]),
            reserve: pda(&[RESERVE_SEED]),
        };
        env.load_orao_network();
        env.init();
        env
    }

    fn load_orao_network(&mut self) {
        let raw: serde_like::Fixture = serde_like::parse(include_str!("fixtures/orao_network_state.json"));
        let network: Pubkey = ORAO_NETWORK.parse().unwrap();
        self.svm
            .set_account(
                network,
                solana_account::Account { lamports: raw.lamports, data: raw.data, owner: ORAO_VRF_ID, executable: false, rent_epoch: 0 },
            )
            .unwrap();
        let treasury: Pubkey = ORAO_TREASURY.parse().unwrap();
        self.svm.airdrop(&treasury, SOL).unwrap();
    }

    fn send(&mut self, ixs: &[Instruction], signers: &[&Keypair]) -> Result<u64, String> {
        self.svm.expire_blockhash();
        let payer = signers[0].pubkey();
        let msg = Message::new_with_blockhash(ixs, Some(&payer), &self.svm.latest_blockhash());
        let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
        match self.svm.send_transaction(tx) {
            Ok(meta) => Ok(meta.compute_units_consumed),
            Err(e) => Err(format!("{:?} {}", e.err, e.meta.logs.join("\n"))),
        }
    }

    fn admin_send(&mut self, ixs: &[Instruction]) -> Result<u64, String> {
        let admin = self.admin.insecure_clone();
        self.send(ixs, &[&admin])
    }

    fn fetch<T: AccountDeserialize>(&self, key: &Pubkey) -> T {
        let acc = self.svm.get_account(key).expect("account exists");
        T::try_deserialize(&mut acc.data.as_slice()).unwrap()
    }

    fn token_balance(&self, key: &Pubkey) -> u64 {
        let acc = self.svm.get_account(key).expect("token account exists");
        u64::from_le_bytes(acc.data[64..72].try_into().unwrap())
    }

    fn ata(&self, owner: &Pubkey) -> Pubkey {
        get_associated_token_address_with_program_id(owner, &self.mint, &TOKEN_2022)
    }

    fn create_ata_ix(&self, payer: &Pubkey, owner: &Pubkey) -> Instruction {
        spl_associated_token_account::instruction::create_associated_token_account_idempotent(payer, owner, &self.mint, &TOKEN_2022)
    }

    fn ix<A: ToAccountMetas, D: InstructionData>(accounts: A, data: D) -> Instruction {
        Instruction::new_with_bytes(riviera::ID, &data.data(), accounts.to_account_metas(None))
    }

    fn init(&mut self) {
        let ix = Self::ix(
            riviera::accounts::InitGlobal {
                admin: self.admin.pubkey(),
                global: self.global,
                mint: self.mint,
                reserve: self.reserve,
                vault: self.vault,
                season_board: pda(&[SEASON_SEED, &1u16.to_le_bytes()]),
                token_program: TOKEN_2022,
                system_program: SYSTEM,
            },
            riviera::instruction::InitGlobal { name: "Riviera Chip".into(), symbol: "CHIP".into(), uri: "https://riviera.example/chip.json".into() },
        );
        self.admin_send(&[ix]).unwrap();
    }

    fn user(&mut self, sol: u64) -> Keypair {
        let k = Keypair::new();
        self.svm.airdrop(&k.pubkey(), sol * SOL).unwrap();
        k
    }

    fn buy(&mut self, user: &Keypair, lamports: u64) -> Result<u64, String> {
        let ata = self.ata(&user.pubkey());
        let create = self.create_ata_ix(&user.pubkey(), &user.pubkey());
        let ix = Self::ix(
            riviera::accounts::BuyChips {
                buyer: user.pubkey(),
                global: self.global,
                mint: self.mint,
                vault: self.vault,
                buyer_token: ata,
                token_program: TOKEN_2022,
                associated_token_program: spl_associated_token_account::program::ID,
                system_program: SYSTEM,
            },
            riviera::instruction::BuyChips { lamports },
        );
        self.send(&[create, ix], &[user])
    }

    fn profile_for(&mut self, user: &Keypair) -> Pubkey {
        let profile = pda(&[PROFILE_SEED, user.pubkey().as_ref()]);
        let ix = Self::ix(
            riviera::accounts::CreateProfile { player: user.pubkey(), global: self.global, profile, system_program: SYSTEM },
            riviera::instruction::CreateProfile {},
        );
        self.send(&[ix], &[user]).unwrap();
        profile
    }

    fn fund_house(&mut self, lamports: u64) {
        let ix = Self::ix(
            riviera::accounts::HouseTreasury {
                admin: self.admin.pubkey(),
                global: self.global,
                mint: self.mint,
                vault: self.vault,
                reserve: self.reserve,
                token_program: TOKEN_2022,
                system_program: SYSTEM,
            },
            riviera::instruction::FundHouse { lamports },
        );
        self.admin_send(&[ix]).unwrap();
    }

    fn open_table(&mut self, table_id: u32, game: u8, rake_bps: u16, rake_cap: u64) -> (Pubkey, Pubkey) {
        self.open_table_with(table_id, game, rake_bps, rake_cap, false)
    }

    fn open_table_with(&mut self, table_id: u32, game: u8, rake_bps: u16, rake_cap: u64, house_plays: bool) -> (Pubkey, Pubkey) {
        let table = pda(&[TABLE_SEED, &table_id.to_le_bytes()]);
        let escrow = pda(&[ESCROW_SEED, table.as_ref()]);
        let ix = Self::ix(
            riviera::accounts::OpenTable {
                admin: self.admin.pubkey(),
                global: self.global,
                table,
                mint: self.mint,
                escrow,
                token_program: TOKEN_2022,
                system_program: SYSTEM,
            },
            riviera::instruction::OpenTable {
                table_id,
                params: TableParams { game, max_seats: 5, min_buy_in: 1_000, max_buy_in: 1_000_000, rake_bps, rake_cap, house_plays },
            },
        );
        self.admin_send(&[ix]).unwrap();
        (table, escrow)
    }

    fn join(&mut self, user: &Keypair, table: Pubkey, escrow: Pubkey, amount: u64) -> Result<u64, String> {
        let ix = Self::ix(
            riviera::accounts::JoinTable {
                player: user.pubkey(),
                global: self.global,
                table,
                profile: pda(&[PROFILE_SEED, user.pubkey().as_ref()]),
                seat: pda(&[SEAT_SEED, table.as_ref(), user.pubkey().as_ref()]),
                mint: self.mint,
                player_token: self.ata(&user.pubkey()),
                escrow,
                token_program: TOKEN_2022,
                system_program: SYSTEM,
            },
            riviera::instruction::JoinTable { amount },
        );
        self.send(&[ix], &[user])
    }

    fn register_agent(&mut self, agent_id: &str) -> Pubkey {
        let key_hash = sha(agent_id.as_bytes());
        let agent = pda(&[AGENT_SEED, &key_hash]);
        let ix = Self::ix(
            riviera::accounts::RegisterAgent {
                admin: self.admin.pubkey(),
                global: self.global,
                agent,
                profile: pda(&[PROFILE_SEED, agent.as_ref()]),
                mint: self.mint,
                agent_token: self.ata(&agent),
                token_program: TOKEN_2022,
                associated_token_program: spl_associated_token_account::program::ID,
                system_program: SYSTEM,
            },
            riviera::instruction::RegisterAgent { agent_id: agent_id.into(), key_hash },
        );
        self.admin_send(&[ix]).unwrap();
        agent
    }

    fn agent_funds(&self, agent: Pubkey) -> riviera::accounts::AgentFunds {
        riviera::accounts::AgentFunds {
            admin: self.admin.pubkey(),
            global: self.global,
            agent,
            mint: self.mint,
            reserve: self.reserve,
            agent_token: self.ata(&agent),
            token_program: TOKEN_2022,
        }
    }

    fn commit(&mut self, table: Pubkey, shoe_id: u64, seed: &[u8; 32], decks: u8) -> Pubkey {
        let shoe = pda(&[SHOE_SEED, table.as_ref(), &shoe_id.to_le_bytes()]);
        let ix = Self::ix(
            riviera::accounts::CommitShuffle { admin: self.admin.pubkey(), global: self.global, table, shoe, system_program: SYSTEM },
            riviera::instruction::CommitShuffle { shoe_id, commitment: sha(seed), decks },
        );
        self.admin_send(&[ix]).unwrap();
        shoe
    }

    fn set_slot_hash(&mut self, slot: u64, hash: [u8; 32]) {
        self.svm.warp_to_slot(slot + 1);
        let hashes = solana_slot_hashes::SlotHashes::new(&[(slot, solana_hash_v4(hash))]);
        self.svm.set_sysvar(&hashes);
    }

    fn lock(&mut self, table: Pubkey, shoe: Pubkey, vrf_request: Option<Pubkey>) -> Result<u64, String> {
        let ix = Self::ix(
            riviera::accounts::LockEntropy { cranker: self.admin.pubkey(), table, shoe, slot_hashes: SLOT_HASHES_ID, vrf_request },
            riviera::instruction::LockEntropy {},
        );
        self.admin_send(&[ix])
    }

    fn settle(&mut self, table: Pubkey, escrow: Pubkey, shoe: Pubkey, seats: &[Pubkey], args: SettleArgs) -> Result<u64, String> {
        let global: GlobalConfig = self.fetch(&self.global);
        let mut ix = Self::ix(
            riviera::accounts::RevealAndSettle {
                admin: self.admin.pubkey(),
                global: self.global,
                table,
                escrow,
                reserve: self.reserve,
                mint: self.mint,
                shoe,
                season_board: pda(&[SEASON_SEED, &global.season.to_le_bytes()]),
                token_program: TOKEN_2022,
            },
            riviera::instruction::RevealAndSettle { args },
        );
        for player in seats {
            ix.accounts.push(anchor_lang::solana_program::instruction::AccountMeta::new(pda(&[SEAT_SEED, table.as_ref(), player.as_ref()]), false));
            ix.accounts.push(anchor_lang::solana_program::instruction::AccountMeta::new(pda(&[PROFILE_SEED, player.as_ref()]), false));
        }
        self.admin_send(&[ix])
    }
}

fn solana_hash_v4(bytes: [u8; 32]) -> solana_hash::Hash {
    solana_hash::Hash::new_from_array(bytes)
}

mod serde_like {
    pub struct Fixture {
        pub lamports: u64,
        pub data: Vec<u8>,
    }

    fn b64(input: &str) -> Vec<u8> {
        const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = Vec::new();
        let mut buf = 0u32;
        let mut bits = 0;
        for c in input.bytes() {
            if c == b'=' {
                break;
            }
            let v = T.iter().position(|&x| x == c).unwrap() as u32;
            buf = (buf << 6) | v;
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push((buf >> bits) as u8);
                buf &= (1 << bits) - 1;
            }
        }
        out
    }

    pub fn parse(json: &str) -> Fixture {
        let lam = json.split("\"lamports\":").nth(1).unwrap();
        let lamports: u64 = lam.chars().take_while(|c| c.is_ascii_digit()).collect::<String>().parse().unwrap();
        let data = json.split("\"data\":[\"").nth(1).unwrap();
        let data = &data[..data.find('"').unwrap()];
        Fixture { lamports, data: b64(data) }
    }
}

fn settle_args(round_id: u64, deltas: Vec<i64>, house_delta: i64, rake: u64, reveal: Option<[u8; 32]>) -> SettleArgs {
    SettleArgs { round_id, deltas, house_delta, rake, first_card: 0, last_card: 10, cards: vec![1, 2, 3], summary_hash: [7; 32], reveal }
}

#[test]
fn buy_and_sell_chips_keep_the_vault_backed() {
    let mut env = Env::new();
    let global: GlobalConfig = env.fetch(&env.global);
    assert_eq!(global.mint, env.mint);
    let mint = env.svm.get_account(&env.mint).unwrap();
    assert_eq!(mint.owner, TOKEN_2022);
    let as_text = String::from_utf8_lossy(&mint.data);
    assert!(as_text.contains("Riviera Chip") && as_text.contains("CHIP"));

    let alice = env.user(5);
    assert!(env.buy(&alice, 500_000).unwrap_err().contains("AmountTooSmall"));
    env.buy(&alice, 2 * SOL).unwrap();
    assert_eq!(env.token_balance(&env.ata(&alice.pubkey())), 200_000);
    let rent0 = env.svm.minimum_balance_for_rent_exemption(0);
    assert_eq!(env.svm.get_balance(&env.vault).unwrap(), rent0 + 2 * SOL);

    let sell = Env::ix(
        riviera::accounts::SellChips {
            seller: alice.pubkey(),
            global: env.global,
            mint: env.mint,
            vault: env.vault,
            seller_token: env.ata(&alice.pubkey()),
            token_program: TOKEN_2022,
            system_program: SYSTEM,
        },
        riviera::instruction::SellChips { amount: 50_000 },
    );
    let before = env.svm.get_balance(&alice.pubkey()).unwrap();
    env.send(&[sell], &[&alice]).unwrap();
    assert_eq!(env.token_balance(&env.ata(&alice.pubkey())), 150_000);
    assert!(env.svm.get_balance(&alice.pubkey()).unwrap() > before + SOL / 2 - 10_000);
    assert_eq!(env.svm.get_balance(&env.vault).unwrap(), rent0 + 3 * SOL / 2);

    let halt = Env::ix(
        riviera::accounts::SetStatus { admin: env.admin.pubkey(), global: env.global },
        riviera::instruction::SetStatus { status: STATUS_WITHDRAW_ONLY },
    );
    env.admin_send(&[halt]).unwrap();
    assert!(env.buy(&alice, SOL).unwrap_err().contains("WithdrawOnly"));

    let mallory = env.user(1);
    let steal = Env::ix(
        riviera::accounts::SetStatus { admin: mallory.pubkey(), global: env.global },
        riviera::instruction::SetStatus { status: STATUS_NORMAL },
    );
    assert!(env.send(&[steal], &[&mallory]).unwrap_err().contains("NotAdmin"));
}

#[test]
fn blackjack_round_settles_against_the_house_with_a_provably_fair_shoe() {
    let mut env = Env::new();
    env.fund_house(10 * SOL);
    assert_eq!(env.token_balance(&env.reserve), 1_000_000);
    let (table, escrow) = env.open_table(1, GAME_BLACKJACK, 0, 0);
    let alice = env.user(5);
    env.buy(&alice, SOL).unwrap();
    assert!(env.join(&alice, table, escrow, 10_000).unwrap_err().contains("AccountNotInitialized"));
    env.profile_for(&alice);
    assert!(env.join(&alice, table, escrow, 10).unwrap_err().contains("BuyInOutOfRange"));
    env.join(&alice, table, escrow, 50_000).unwrap();
    assert_eq!(env.token_balance(&escrow), 50_000);

    let agent = env.register_agent("byte:run_123");
    let fund = Env::ix(env.agent_funds(agent), riviera::instruction::FundAgent { amount: 100_000 });
    env.admin_send(&[fund]).unwrap();
    let join_agent = Env::ix(
        riviera::accounts::JoinTableAgent {
            admin: env.admin.pubkey(),
            global: env.global,
            table,
            agent,
            seat: pda(&[SEAT_SEED, table.as_ref(), agent.as_ref()]),
            mint: env.mint,
            agent_token: env.ata(&agent),
            escrow,
            token_program: TOKEN_2022,
            system_program: SYSTEM,
        },
        riviera::instruction::JoinTableAgent { amount: 80_000 },
    );
    env.admin_send(&[join_agent]).unwrap();
    assert_eq!(env.token_balance(&escrow), 130_000);

    let seed = [42u8; 32];
    let shoe = env.commit(table, 1, &seed, 6);
    assert!(env.lock(table, shoe, None).unwrap_err().contains("EntropyTooEarly"));
    let shoe_state: Shoe = env.fetch(&shoe);
    env.set_slot_hash(shoe_state.commit_slot + 1, [9u8; 32]);
    env.lock(table, shoe, None).unwrap();
    let shoe_state: Shoe = env.fetch(&shoe);
    assert_eq!(shoe_state.status, SHOE_LOCKED);
    assert_eq!(shoe_state.public_seed, [9u8; 32]);

    let players = [alice.pubkey(), agent];
    assert!(env.settle(table, escrow, shoe, &players, settle_args(1, vec![2_500, -5_000], 1_000, 0, None)).unwrap_err().contains("NotZeroSum"));
    assert!(env.settle(table, escrow, shoe, &players, settle_args(1, vec![2_500, -5_000], 2_400, 100, None)).unwrap_err().contains("InvalidRake"));
    assert!(env.settle(table, escrow, shoe, &players, settle_args(1, vec![-60_000, 0], 60_000, 0, None)).unwrap_err().contains("NegativeBalance"));
    let cu = env.settle(table, escrow, shoe, &players, settle_args(1, vec![2_500, -5_000], 2_500, 0, None)).unwrap();
    assert!(cu < 200_000, "settle used {cu} CU");
    assert!(env.settle(table, escrow, shoe, &players, settle_args(1, vec![2_500, -5_000], 2_500, 0, None)).unwrap_err().contains("RoundAlreadySettled"));

    let seat_alice: Seat = env.fetch(&pda(&[SEAT_SEED, table.as_ref(), alice.pubkey().as_ref()]));
    let seat_agent: Seat = env.fetch(&pda(&[SEAT_SEED, table.as_ref(), agent.as_ref()]));
    assert_eq!(seat_alice.balance, 52_500);
    assert_eq!(seat_agent.balance, 75_000);
    assert_eq!(env.token_balance(&escrow), 127_500);
    assert_eq!(env.token_balance(&env.reserve), 1_000_000 - 100_000 + 2_500);
    let prof: Profile = env.fetch(&pda(&[PROFILE_SEED, alice.pubkey().as_ref()]));
    assert_eq!((prof.hands_played, prof.hands_won, prof.net_cents), (1, 1, 2_500));
    let board: SeasonBoard = env.fetch(&pda(&[SEASON_SEED, &1u16.to_le_bytes()]));
    assert_eq!(board.entries[0].player, alice.pubkey());
    assert_eq!(board.entries[1].player, agent);

    env.settle(table, escrow, shoe, &players, settle_args(2, vec![-10_000, 25_000], -15_000, 0, None)).unwrap();
    assert_eq!(env.token_balance(&escrow), 142_500);

    assert!(env.settle(table, escrow, shoe, &players, settle_args(3, vec![0, 0], 0, 0, Some([1u8; 32]))).unwrap_err().contains("CommitmentMismatch"));
    env.settle(table, escrow, shoe, &players, settle_args(3, vec![0, 0], 0, 0, Some(seed))).unwrap();
    let shoe_state: Shoe = env.fetch(&shoe);
    assert_eq!(shoe_state.status, SHOE_REVEALED);
    assert_eq!(shoe_state.server_seed, seed);
    let close = Env::ix(
        riviera::accounts::CloseShoe { admin: env.admin.pubkey(), global: env.global, table, shoe },
        riviera::instruction::CloseShoe {},
    );
    env.admin_send(&[close]).unwrap();
    assert!(env.svm.get_account(&shoe).map(|a| a.lamports == 0).unwrap_or(true));

    let leave_solo = Env::ix(
        riviera::accounts::LeaveTable {
            player: alice.pubkey(),
            admin: alice.pubkey(),
            global: env.global,
            table,
            seat: pda(&[SEAT_SEED, table.as_ref(), alice.pubkey().as_ref()]),
            mint: env.mint,
            player_token: env.ata(&alice.pubkey()),
            escrow,
            token_program: TOKEN_2022,
        },
        riviera::instruction::LeaveTable {},
    );
    assert!(env.send(&[leave_solo], &[&alice]).unwrap_err().contains("NotAdmin"));
    let force = Env::ix(
        riviera::accounts::ForceLeaveTable {
            player: alice.pubkey(),
            global: env.global,
            table,
            seat: pda(&[SEAT_SEED, table.as_ref(), alice.pubkey().as_ref()]),
            mint: env.mint,
            player_token: env.ata(&alice.pubkey()),
            escrow,
            token_program: TOKEN_2022,
        },
        riviera::instruction::ForceLeaveTable {},
    );
    assert!(env.send(std::slice::from_ref(&force), &[&alice]).unwrap_err().contains("ForceLeaveTooEarly"));
    let mut clock: solana_clock::Clock = env.svm.get_sysvar();
    clock.unix_timestamp += FORCE_LEAVE_AFTER_SECS + 1;
    env.svm.set_sysvar(&clock);
    let before = env.token_balance(&env.ata(&alice.pubkey()));
    env.send(&[force], &[&alice]).unwrap();
    assert_eq!(env.token_balance(&env.ata(&alice.pubkey())), before + 42_500);

    let leave_agent = Env::ix(
        riviera::accounts::LeaveTableAgent {
            admin: env.admin.pubkey(),
            global: env.global,
            table,
            agent,
            seat: pda(&[SEAT_SEED, table.as_ref(), agent.as_ref()]),
            mint: env.mint,
            agent_token: env.ata(&agent),
            escrow,
            token_program: TOKEN_2022,
        },
        riviera::instruction::LeaveTableAgent {},
    );
    env.admin_send(&[leave_agent]).unwrap();
    assert_eq!(env.token_balance(&escrow), 0);
    let sweep = Env::ix(env.agent_funds(agent), riviera::instruction::SweepAgent {});
    env.admin_send(&[sweep]).unwrap();
    assert_eq!(env.token_balance(&env.ata(&agent)), 0);
    let t: Table = env.fetch(&table);
    assert_eq!((t.escrow_total, t.seated, t.rounds_settled, t.house_net), (0, 0, 3, -12_500));
    assert_eq!(env.token_balance(&env.reserve), 1_007_500);
}

#[test]
fn poker_rake_goes_to_the_reserve_and_the_house_never_plays() {
    let mut env = Env::new();
    env.fund_house(SOL);
    let (table, escrow) = env.open_table(7, GAME_POKER, 500, 600);
    let a = env.user(3);
    let b = env.user(3);
    for u in [&a, &b] {
        env.buy(u, SOL).unwrap();
        env.profile_for(u);
        env.join(u, table, escrow, 40_000).unwrap();
    }
    let seed = [3u8; 32];
    let shoe = env.commit(table, 11, &seed, 1);
    let state: Shoe = env.fetch(&shoe);
    env.set_slot_hash(state.commit_slot + 2, [5u8; 32]);
    env.lock(table, shoe, None).unwrap();
    let players = [a.pubkey(), b.pubkey()];
    assert!(env.settle(table, escrow, shoe, &players, settle_args(1, vec![1_000, -1_000], 0, 700, None)).unwrap_err().contains("NotZeroSum"));
    assert!(env.settle(table, escrow, shoe, &players, settle_args(1, vec![1_000, -1_600], 0, 600, None)).is_ok());
    assert!(env.settle(table, escrow, shoe, &players, settle_args(2, vec![1_000, -2_000], 300, 700, None)).unwrap_err().contains("HouseAtPoker"));
    assert!(env.settle(table, escrow, shoe, &players, settle_args(2, vec![9_300, -10_000], 0, 700, Some(seed))).unwrap_err().contains("InvalidRake"));
    let reserve = env.token_balance(&env.reserve);
    assert_eq!(reserve, 100_000 + 600);
    let t: Table = env.fetch(&table);
    assert_eq!((t.rake_total, t.escrow_total), (600, 79_400));
    env.commit(table, 12, &seed, 1);
    let ix = Env::ix(
        riviera::accounts::CommitShuffle { admin: env.admin.pubkey(), global: env.global, table, shoe: pda(&[SHOE_SEED, table.as_ref(), &10u64.to_le_bytes()]), system_program: SYSTEM },
        riviera::instruction::CommitShuffle { shoe_id: 10, commitment: [0; 32], decks: 1 },
    );
    assert!(env.admin_send(&[ix]).unwrap_err().contains("ShoeOutOfOrder"));
}

#[test]
fn orao_vrf_commit_requests_randomness_and_lock_reads_it() {
    let mut env = Env::new();
    let (table, _escrow) = env.open_table(3, GAME_BACCARAT, 0, 0);
    let seed = [8u8; 32];
    let commitment = sha(&seed);
    let shoe_id = 1u64;
    let shoe = pda(&[SHOE_SEED, table.as_ref(), &shoe_id.to_le_bytes()]);
    let orao_seed = riviera::instructions::orao_seed_for(&table, shoe_id, &commitment);
    let request = Pubkey::find_program_address(&[b"orao-vrf-randomness-request", &orao_seed], &ORAO_VRF_ID).0;
    let ix = Env::ix(
        riviera::accounts::CommitShuffleVrf {
            admin: env.admin.pubkey(),
            global: env.global,
            table,
            shoe,
            vrf_network_state: ORAO_NETWORK.parse().unwrap(),
            vrf_treasury: ORAO_TREASURY.parse().unwrap(),
            vrf_request: request,
            vrf_program: ORAO_VRF_ID,
            system_program: SYSTEM,
        },
        riviera::instruction::CommitShuffleVrf { shoe_id, commitment, decks: 8 },
    );
    env.admin_send(&[ix]).unwrap();
    let req = env.svm.get_account(&request).expect("ORAO request account created");
    assert_eq!(req.owner, ORAO_VRF_ID);
    let state: Shoe = env.fetch(&shoe);
    assert_eq!(state.entropy_source, ENTROPY_ORAO);
    env.svm.warp_to_slot(state.commit_slot + 2);
    assert!(env.lock(table, shoe, Some(request)).unwrap_err().contains("RandomnessPending"));

    let randomness = [0xabu8; 64];
    let fulfilled = orao_solana_vrf::state::RandomnessV2 {
        request: orao_solana_vrf::state::RequestAccount::Fulfilled(orao_solana_vrf::state::FulfilledRequest {
            client: env.admin.pubkey(),
            seed: orao_seed,
            randomness,
        }),
    };
    let mut data = <orao_solana_vrf::state::RandomnessV2 as anchor_lang::Discriminator>::DISCRIMINATOR.to_vec();
    fulfilled.serialize(&mut data).unwrap();
    let mut acc = req.clone();
    data.resize(acc.data.len().max(data.len()), 0);
    acc.data = data;
    env.svm.set_account(request, acc).unwrap();
    env.lock(table, shoe, Some(request)).unwrap();
    let state: Shoe = env.fetch(&shoe);
    assert_eq!(state.status, SHOE_LOCKED);
    assert_eq!(state.public_seed, sha(&randomness));
    assert_eq!(state.entropy_source, ENTROPY_ORAO);
}

#[test]
fn orao_timeout_falls_back_to_the_slot_hash() {
    let mut env = Env::new();
    let (table, _escrow) = env.open_table(4, GAME_BACCARAT, 0, 0);
    let commitment = sha(&[1u8; 32]);
    let shoe = pda(&[SHOE_SEED, table.as_ref(), &1u64.to_le_bytes()]);
    let orao_seed = riviera::instructions::orao_seed_for(&table, 1, &commitment);
    let request = Pubkey::find_program_address(&[b"orao-vrf-randomness-request", &orao_seed], &ORAO_VRF_ID).0;
    let ix = Env::ix(
        riviera::accounts::CommitShuffleVrf {
            admin: env.admin.pubkey(),
            global: env.global,
            table,
            shoe,
            vrf_network_state: ORAO_NETWORK.parse().unwrap(),
            vrf_treasury: ORAO_TREASURY.parse().unwrap(),
            vrf_request: request,
            vrf_program: ORAO_VRF_ID,
            system_program: SYSTEM,
        },
        riviera::instruction::CommitShuffleVrf { shoe_id: 1, commitment, decks: 8 },
    );
    env.admin_send(&[ix]).unwrap();
    let state: Shoe = env.fetch(&shoe);
    env.set_slot_hash(state.commit_slot + ORAO_TIMEOUT_SLOTS + 5, [4u8; 32]);
    env.lock(table, shoe, Some(request)).unwrap();
    let state: Shoe = env.fetch(&shoe);
    assert_eq!(state.entropy_source, ENTROPY_ORAO_TIMEOUT);
    assert_eq!(state.public_seed, [4u8; 32]);
}

#[test]
fn badges_are_metaplex_core_assets_in_the_riviera_collection() {
    let mut env = Env::new();
    let alice = env.user(2);
    let profile = env.profile_for(&alice);
    let collection = pda(&[COLLECTION_SEED]);
    let ix = Env::ix(
        riviera::accounts::CreateBadgeCollection { admin: env.admin.pubkey(), global: env.global, collection, mpl_core: MPL_CORE_ID, system_program: SYSTEM },
        riviera::instruction::CreateBadgeCollection { name: "Riviera Badges".into(), uri: "https://riviera.example/badges.json".into() },
    );
    env.admin_send(&[ix]).unwrap();
    assert_eq!(env.svm.get_account(&collection).unwrap().owner, MPL_CORE_ID);
    let award = |badge_id: u8| {
        Env::ix(
            riviera::accounts::AwardBadge {
                admin: env.admin.pubkey(),
                global: env.global,
                profile,
                player: alice.pubkey(),
                asset: pda(&[BADGE_SEED, alice.pubkey().as_ref(), &[badge_id]]),
                collection,
                mpl_core: MPL_CORE_ID,
                system_program: SYSTEM,
            },
            riviera::instruction::AwardBadge { badge_id, name: "Naturel x3".into(), uri: "https://riviera.example/badges/natural3.json".into() },
        )
    };
    let first = award(3);
    let again = award(3);
    env.admin_send(&[first]).unwrap();
    let asset = env.svm.get_account(&pda(&[BADGE_SEED, alice.pubkey().as_ref(), &[3]])).unwrap();
    assert_eq!(asset.owner, MPL_CORE_ID);
    assert_eq!(&asset.data[1..33], alice.pubkey().as_ref());
    let p: Profile = env.fetch(&profile);
    assert_eq!(p.badges, 1 << 3);
    assert!(env.admin_send(&[again]).unwrap_err().contains("BadgeAlreadyAwarded"));

    let quality = Env::ix(
        riviera::accounts::RecordQuality { admin: env.admin.pubkey(), global: env.global, profile },
        riviera::instruction::RecordQuality { good: 18, total: 20, ev_loss_cents: 340 },
    );
    env.admin_send(&[quality]).unwrap();
    let p: Profile = env.fetch(&profile);
    assert_eq!((p.quality_bps, p.ev_loss_cents), (9_000, 340));
}

#[test]
fn seasons_advance_one_at_a_time() {
    let mut env = Env::new();
    let wrong = Env::ix(
        riviera::accounts::StartSeason { admin: env.admin.pubkey(), global: env.global, season_board: pda(&[SEASON_SEED, &3u16.to_le_bytes()]), system_program: SYSTEM },
        riviera::instruction::StartSeason { season: 3 },
    );
    assert!(env.admin_send(&[wrong]).unwrap_err().contains("WrongSeason"));
    let ok = Env::ix(
        riviera::accounts::StartSeason { admin: env.admin.pubkey(), global: env.global, season_board: pda(&[SEASON_SEED, &2u16.to_le_bytes()]), system_program: SYSTEM },
        riviera::instruction::StartSeason { season: 2 },
    );
    env.admin_send(&[ok]).unwrap();
    let g: GlobalConfig = env.fetch(&env.global);
    assert_eq!(g.season, 2);
}

#[test]
fn house_bots_can_play_poker_when_the_table_allows_it_and_the_chip_uri_can_move() {
    let mut env = Env::new();
    env.fund_house(SOL);
    let (table, escrow) = env.open_table_with(9, GAME_POKER, 500, 600, true);
    let a = env.user(3);
    env.buy(&a, SOL).unwrap();
    env.profile_for(&a);
    env.join(&a, table, escrow, 40_000).unwrap();
    let seed = [6u8; 32];
    let shoe = env.commit(table, 1, &seed, 1);
    let state: Shoe = env.fetch(&shoe);
    env.set_slot_hash(state.commit_slot + 1, [2u8; 32]);
    env.lock(table, shoe, None).unwrap();
    env.settle(table, escrow, shoe, &[a.pubkey()], settle_args(1, vec![-3_000], 2_700, 300, Some(seed))).unwrap();
    assert_eq!(env.token_balance(&escrow), 37_000);
    assert_eq!(env.token_balance(&env.reserve), 100_000 + 3_000);

    let uri = "https://casino-riviera.vercel.app/chip.json".to_string();
    let ix = Env::ix(
        riviera::accounts::UpdateChipUri { admin: env.admin.pubkey(), global: env.global, mint: env.mint, token_program: TOKEN_2022, system_program: SYSTEM },
        riviera::instruction::UpdateChipUri { uri: uri.clone() },
    );
    env.admin_send(&[ix]).unwrap();
    let mint = env.svm.get_account(&env.mint).unwrap();
    assert!(String::from_utf8_lossy(&mint.data).contains(&uri));
}

#[test]
fn the_house_can_cash_out_a_human_seat_and_sessions_are_proved_by_signature() {
    let mut env = Env::new();
    let (table, escrow) = env.open_table(5, GAME_BLACKJACK, 0, 0);
    let alice = env.user(3);
    env.buy(&alice, SOL).unwrap();
    env.profile_for(&alice);
    env.join(&alice, table, escrow, 30_000).unwrap();
    let before = env.token_balance(&env.ata(&alice.pubkey()));
    let ix = Env::ix(
        riviera::accounts::CashoutPlayer {
            admin: env.admin.pubkey(),
            global: env.global,
            table,
            player: alice.pubkey(),
            seat: pda(&[SEAT_SEED, table.as_ref(), alice.pubkey().as_ref()]),
            mint: env.mint,
            player_token: env.ata(&alice.pubkey()),
            escrow,
            token_program: TOKEN_2022,
        },
        riviera::instruction::CashoutPlayer {},
    );
    let mallory = env.user(1);
    let mut forged = ix.clone();
    forged.accounts[0].pubkey = mallory.pubkey();
    assert!(env.send(&[forged], &[&mallory]).unwrap_err().contains("NotAdmin"));
    env.admin_send(&[ix]).unwrap();
    assert_eq!(env.token_balance(&env.ata(&alice.pubkey())), before + 30_000);
    assert!(env.svm.get_account(&pda(&[SEAT_SEED, table.as_ref(), alice.pubkey().as_ref()])).map(|a| a.lamports == 0).unwrap_or(true));

    let prove = Env::ix(riviera::accounts::ProveSession { player: alice.pubkey() }, riviera::instruction::ProveSession { nonce: [5; 32] });
    env.send(&[prove], &[&alice]).unwrap();
}
