use anchor_lang::prelude::*;

#[event]
pub struct ChipsBought {
    pub buyer: Pubkey,
    pub lamports: u64,
    pub amount: u64,
}

#[event]
pub struct ChipsSold {
    pub seller: Pubkey,
    pub lamports: u64,
    pub amount: u64,
}

#[event]
pub struct HouseFunded {
    pub lamports: u64,
    pub amount: u64,
}

#[event]
pub struct TableOpened {
    pub table: Pubkey,
    pub table_id: u32,
    pub game: u8,
}

#[event]
pub struct SeatChanged {
    pub table: Pubkey,
    pub player: Pubkey,
    pub balance: u64,
    pub joined: bool,
}

#[event]
pub struct ShuffleCommitted {
    pub table: Pubkey,
    pub shoe_id: u64,
    pub commitment: [u8; 32],
    pub commit_slot: u64,
    pub entropy_source: u8,
    pub decks: u8,
}

#[event]
pub struct EntropyLocked {
    pub table: Pubkey,
    pub shoe_id: u64,
    pub public_seed: [u8; 32],
    pub public_seed_slot: u64,
    pub entropy_source: u8,
}

#[event]
pub struct ShuffleRevealed {
    pub table: Pubkey,
    pub shoe_id: u64,
    pub server_seed: [u8; 32],
    pub commitment: [u8; 32],
    pub public_seed: [u8; 32],
    pub decks: u8,
}

#[event]
pub struct HandSettled {
    pub table: Pubkey,
    pub game: u8,
    pub round_id: u64,
    pub shoe_id: u64,
    pub players: Vec<Pubkey>,
    pub deltas: Vec<i64>,
    pub house_delta: i64,
    pub rake: u64,
    pub first_card: u16,
    pub last_card: u16,
    pub cards: Vec<u8>,
    pub summary_hash: [u8; 32],
}

#[event]
pub struct QualityRecorded {
    pub player: Pubkey,
    pub good: u32,
    pub total: u32,
    pub ev_loss_cents: u64,
    pub quality_bps: u16,
}

#[event]
pub struct BadgeAwarded {
    pub player: Pubkey,
    pub badge_id: u8,
    pub asset: Pubkey,
    pub name: String,
}

#[event]
pub struct AgentRegistered {
    pub agent: Pubkey,
    pub agent_id: String,
}

#[event]
pub struct SessionProved {
    pub player: Pubkey,
    pub nonce: [u8; 32],
    pub slot: u64,
}
