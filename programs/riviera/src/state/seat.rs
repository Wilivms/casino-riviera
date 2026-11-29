use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Seat {
    pub table: Pubkey,
    pub player: Pubkey,
    pub kind: u8,
    pub bump: u8,
    pub balance: u64,
    pub bought_in: u64,
    pub hands: u32,
    pub joined_at: i64,
    pub _reserved: [u8; 32],
}
