use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Shoe {
    pub table: Pubkey,
    pub shoe_id: u64,
    pub decks: u8,
    pub status: u8,
    pub entropy_source: u8,
    pub bump: u8,
    pub commitment: [u8; 32],
    pub commit_slot: u64,
    pub orao_seed: [u8; 32],
    pub public_seed: [u8; 32],
    pub public_seed_slot: u64,
    pub server_seed: [u8; 32],
    pub rounds: u32,
    pub _reserved: [u8; 32],
}
