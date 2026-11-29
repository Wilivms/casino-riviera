use anchor_lang::prelude::*;
use solana_sha256_hasher::{hash, hashv};

use crate::constants::*;
use crate::error::RivieraError;
use crate::events::{EntropyLocked, ShuffleCommitted, ShuffleRevealed};
use crate::state::{GlobalConfig, Shoe, Table};

pub fn orao_seed_for(table: &Pubkey, shoe_id: u64, commitment: &[u8; 32]) -> [u8; 32] {
    hashv(&[b"riviera", table.as_ref(), &shoe_id.to_le_bytes(), commitment]).to_bytes()
}

pub fn most_recent_slot_hash(data: &[u8]) -> Result<(u64, [u8; 32])> {
    require!(data.len() >= 8 + 40, RivieraError::InvalidSlotHashes);
    let len = u64::from_le_bytes(data[0..8].try_into().map_err(|_| RivieraError::InvalidSlotHashes)?);
    require!(len > 0, RivieraError::InvalidSlotHashes);
    let slot = u64::from_le_bytes(data[8..16].try_into().map_err(|_| RivieraError::InvalidSlotHashes)?);
    let mut h = [0u8; 32];
    h.copy_from_slice(&data[16..48]);
    Ok((slot, h))
}

#[derive(Accounts)]
#[instruction(shoe_id: u64)]
pub struct CommitShuffle<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(init, payer = admin, space = 8 + Shoe::INIT_SPACE, seeds = [SHOE_SEED, table.key().as_ref(), &shoe_id.to_le_bytes()], bump)]
    pub shoe: Box<Account<'info, Shoe>>,
    pub system_program: Program<'info, System>,
}

struct NewShoe {
    table_key: Pubkey,
    shoe_id: u64,
    commitment: [u8; 32],
    decks: u8,
    source: u8,
    bump: u8,
}

fn start_shoe(table: &mut Table, shoe: &mut Shoe, n: NewShoe) -> Result<u64> {
    let NewShoe { table_key, shoe_id, commitment, decks, source, bump } = n;
    require!(shoe_id > table.last_shoe, RivieraError::ShoeOutOfOrder);
    require!((1..=8).contains(&decks), RivieraError::InvalidLimits);
    let slot = Clock::get()?.slot;
    table.last_shoe = shoe_id;
    shoe.table = table_key;
    shoe.shoe_id = shoe_id;
    shoe.decks = decks;
    shoe.status = SHOE_COMMITTED;
    shoe.entropy_source = source;
    shoe.bump = bump;
    shoe.commitment = commitment;
    shoe.commit_slot = slot;
    Ok(slot)
}

pub fn handle_commit_shuffle(ctx: Context<CommitShuffle>, shoe_id: u64, commitment: [u8; 32], decks: u8) -> Result<()> {
    ctx.accounts.global.require_not_halted()?;
    let table_key = ctx.accounts.table.key();
    let slot = start_shoe(
        &mut ctx.accounts.table,
        &mut ctx.accounts.shoe,
        NewShoe { table_key, shoe_id, commitment, decks, source: ENTROPY_SLOT_HASH, bump: ctx.bumps.shoe },
    )?;
    emit!(ShuffleCommitted { table: table_key, shoe_id, commitment, commit_slot: slot, entropy_source: ENTROPY_SLOT_HASH, decks });
    Ok(())
}

#[derive(Accounts)]
#[instruction(shoe_id: u64)]
pub struct CommitShuffleVrf<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(init, payer = admin, space = 8 + Shoe::INIT_SPACE, seeds = [SHOE_SEED, table.key().as_ref(), &shoe_id.to_le_bytes()], bump)]
    pub shoe: Box<Account<'info, Shoe>>,
    /// CHECK: ORAO network configuration PDA, validated by the ORAO program during the CPI.
    #[account(mut)]
    pub vrf_network_state: UncheckedAccount<'info>,
    /// CHECK: ORAO treasury, validated against the network configuration by the ORAO program.
    #[account(mut)]
    pub vrf_treasury: UncheckedAccount<'info>,
    /// CHECK: ORAO randomness request PDA; the address is derived and checked in the handler.
    #[account(mut)]
    pub vrf_request: UncheckedAccount<'info>,
    /// CHECK: address constrained to the ORAO VRF program id.
    #[account(address = ORAO_VRF_ID)]
    pub vrf_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_commit_shuffle_vrf(ctx: Context<CommitShuffleVrf>, shoe_id: u64, commitment: [u8; 32], decks: u8) -> Result<()> {
    ctx.accounts.global.require_not_halted()?;
    let table_key = ctx.accounts.table.key();
    let seed = orao_seed_for(&table_key, shoe_id, &commitment);
    let expected = Pubkey::find_program_address(&[b"orao-vrf-randomness-request", &seed], &ORAO_VRF_ID).0;
    require_keys_eq!(ctx.accounts.vrf_request.key(), expected, RivieraError::WrongRandomnessAccount);
    let slot = start_shoe(
        &mut ctx.accounts.table,
        &mut ctx.accounts.shoe,
        NewShoe { table_key, shoe_id, commitment, decks, source: ENTROPY_ORAO, bump: ctx.bumps.shoe },
    )?;
    ctx.accounts.shoe.orao_seed = seed;
    orao_solana_vrf::cpi::request_v2(
        CpiContext::new(
            ORAO_VRF_ID,
            orao_solana_vrf::cpi::accounts::RequestV2 {
                payer: ctx.accounts.admin.to_account_info(),
                network_state: ctx.accounts.vrf_network_state.to_account_info(),
                treasury: ctx.accounts.vrf_treasury.to_account_info(),
                request: ctx.accounts.vrf_request.to_account_info(),
                system_program: ctx.accounts.system_program.to_account_info(),
            },
        ),
        seed,
    )?;
    emit!(ShuffleCommitted { table: table_key, shoe_id, commitment, commit_slot: slot, entropy_source: ENTROPY_ORAO, decks });
    Ok(())
}

#[derive(Accounts)]
pub struct LockEntropy<'info> {
    pub cranker: Signer<'info>,
    #[account(seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, has_one = table, seeds = [SHOE_SEED, table.key().as_ref(), &shoe.shoe_id.to_le_bytes()], bump = shoe.bump)]
    pub shoe: Box<Account<'info, Shoe>>,
    /// CHECK: address constrained to the SlotHashes sysvar; parsed in the handler.
    #[account(address = SLOT_HASHES_ID)]
    pub slot_hashes: UncheckedAccount<'info>,
    /// CHECK: ORAO randomness request PDA; the address is derived and checked in the handler.
    pub vrf_request: Option<UncheckedAccount<'info>>,
}

fn read_orao(request: &AccountInfo, seed: &[u8; 32]) -> Result<Option<[u8; 32]>> {
    let expected = Pubkey::find_program_address(&[b"orao-vrf-randomness-request", seed], &ORAO_VRF_ID).0;
    require_keys_eq!(request.key(), expected, RivieraError::WrongRandomnessAccount);
    require_keys_eq!(*request.owner, ORAO_VRF_ID, RivieraError::WrongRandomnessAccount);
    let data = request.try_borrow_data()?;
    let parsed = orao_solana_vrf::state::RandomnessV2::try_deserialize(&mut &data[..])?;
    Ok(parsed.fulfilled().map(|f| {
        let mut out = [0u8; 32];
        out.copy_from_slice(&hash(&f.randomness).to_bytes());
        out
    }))
}

pub fn handle_lock_entropy(ctx: Context<LockEntropy>) -> Result<()> {
    let shoe = &mut ctx.accounts.shoe;
    require!(shoe.status == SHOE_COMMITTED, RivieraError::WrongShoeState);
    let clock = Clock::get()?;
    let mut source = shoe.entropy_source;
    let mut public_seed: Option<[u8; 32]> = None;
    if source == ENTROPY_ORAO {
        let request = ctx.accounts.vrf_request.as_ref().ok_or(RivieraError::WrongRandomnessAccount)?;
        match read_orao(&request.to_account_info(), &shoe.orao_seed)? {
            Some(seed) => public_seed = Some(seed),
            None => {
                require!(clock.slot > shoe.commit_slot + ORAO_TIMEOUT_SLOTS, RivieraError::RandomnessPending);
                source = ENTROPY_ORAO_TIMEOUT;
            }
        }
    }
    let seed_slot = if let Some(seed) = public_seed {
        shoe.public_seed = seed;
        clock.slot
    } else {
        let data = ctx.accounts.slot_hashes.try_borrow_data()?;
        let (slot, h) = most_recent_slot_hash(&data)?;
        require!(slot > shoe.commit_slot, RivieraError::EntropyTooEarly);
        shoe.public_seed = h;
        slot
    };
    require!(seed_slot > shoe.commit_slot, RivieraError::EntropyTooEarly);
    shoe.public_seed_slot = seed_slot;
    shoe.entropy_source = source;
    shoe.status = SHOE_LOCKED;
    emit!(EntropyLocked { table: shoe.table, shoe_id: shoe.shoe_id, public_seed: shoe.public_seed, public_seed_slot: seed_slot, entropy_source: source });
    Ok(())
}

pub fn reveal_into(shoe: &mut Shoe, seed: [u8; 32]) -> Result<()> {
    require!(shoe.status == SHOE_LOCKED, RivieraError::WrongShoeState);
    require!(hash(&seed).to_bytes() == shoe.commitment, RivieraError::CommitmentMismatch);
    shoe.server_seed = seed;
    shoe.status = SHOE_REVEALED;
    emit!(ShuffleRevealed {
        table: shoe.table,
        shoe_id: shoe.shoe_id,
        server_seed: seed,
        commitment: shoe.commitment,
        public_seed: shoe.public_seed,
        decks: shoe.decks,
    });
    Ok(())
}

#[derive(Accounts)]
pub struct RevealShuffle<'info> {
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, has_one = table, seeds = [SHOE_SEED, table.key().as_ref(), &shoe.shoe_id.to_le_bytes()], bump = shoe.bump)]
    pub shoe: Box<Account<'info, Shoe>>,
}

pub fn handle_reveal_shuffle(ctx: Context<RevealShuffle>, seed: [u8; 32]) -> Result<()> {
    reveal_into(&mut ctx.accounts.shoe, seed)
}

#[derive(Accounts)]
pub struct CloseShoe<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, close = admin, has_one = table, constraint = shoe.status == SHOE_REVEALED @ RivieraError::ShoeNotRevealed, seeds = [SHOE_SEED, table.key().as_ref(), &shoe.shoe_id.to_le_bytes()], bump = shoe.bump)]
    pub shoe: Box<Account<'info, Shoe>>,
}

pub fn handle_close_shoe(_ctx: Context<CloseShoe>) -> Result<()> {
    Ok(())
}
