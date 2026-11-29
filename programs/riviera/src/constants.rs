use anchor_lang::prelude::*;

pub const GLOBAL_SEED: &[u8] = b"global";
pub const MINT_SEED: &[u8] = b"chip";
pub const VAULT_SEED: &[u8] = b"vault";
pub const RESERVE_SEED: &[u8] = b"reserve";
pub const AGENT_SEED: &[u8] = b"agent";
pub const PROFILE_SEED: &[u8] = b"profile";
pub const TABLE_SEED: &[u8] = b"table";
pub const ESCROW_SEED: &[u8] = b"escrow";
pub const SEAT_SEED: &[u8] = b"seat";
pub const SHOE_SEED: &[u8] = b"shoe";
pub const SEASON_SEED: &[u8] = b"season";
pub const BADGE_SEED: &[u8] = b"badge";
pub const COLLECTION_SEED: &[u8] = b"badges";

pub const CHIP_DECIMALS: u8 = 2;
pub const CHIPS_PER_SOL: u64 = 1_000;
pub const CENTS_PER_CHIP: u64 = 100;
pub const LAMPORTS_PER_CENT: u64 = 1_000_000_000 / (CHIPS_PER_SOL * CENTS_PER_CHIP);
pub const MIN_BUY_LAMPORTS: u64 = 1_000_000;

pub const GAME_BLACKJACK: u8 = 0;
pub const GAME_BACCARAT: u8 = 1;
pub const GAME_POKER: u8 = 2;

pub const STATUS_NORMAL: u8 = 0;
pub const STATUS_HALTED: u8 = 1;
pub const STATUS_WITHDRAW_ONLY: u8 = 2;

pub const ENTROPY_SLOT_HASH: u8 = 0;
pub const ENTROPY_ORAO: u8 = 1;
pub const ENTROPY_ORAO_TIMEOUT: u8 = 2;
pub const ORAO_TIMEOUT_SLOTS: u64 = 150;

pub const SHOE_COMMITTED: u8 = 0;
pub const SHOE_LOCKED: u8 = 1;
pub const SHOE_REVEALED: u8 = 2;

pub const KIND_HUMAN: u8 = 0;
pub const KIND_AGENT: u8 = 1;

pub const FORCE_LEAVE_AFTER_SECS: i64 = 600;
pub const LEADERBOARD_SIZE: usize = 10;
pub const MAX_SEATS_PER_SETTLE: usize = 6;
pub const MAX_RAKE_BPS: u64 = 1_000;

pub const ORAO_VRF_ID: Pubkey = pubkey!("VRFzZoJdhFWL8rkvu87LpKM3RbcVezpMEc6X5GVDr7y");
pub const MPL_CORE_ID: Pubkey = pubkey!("CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d");
pub const SLOT_HASHES_ID: Pubkey = pubkey!("SysvarS1otHashes111111111111111111111111111");
