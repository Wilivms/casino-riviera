use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Table {
    pub table_id: u32,
    pub game: u8,
    pub bump: u8,
    pub escrow_bump: u8,
    pub open: bool,
    pub max_seats: u8,
    pub seated: u8,
    pub rake_bps: u16,
    pub house_plays: bool,
    pub rake_cap: u64,
    pub min_buy_in: u64,
    pub max_buy_in: u64,
    pub escrow: Pubkey,
    pub escrow_total: u64,
    pub last_round: u64,
    pub last_shoe: u64,
    pub rounds_settled: u64,
    pub rake_total: u64,
    pub house_net: i64,
    pub last_settled_at: i64,
    pub created_at: i64,
    pub _reserved: [u8; 64],
}
