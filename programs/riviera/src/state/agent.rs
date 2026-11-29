use anchor_lang::prelude::*;

pub const MAX_AGENT_ID: usize = 64;

#[account]
#[derive(InitSpace)]
pub struct Agent {
    pub key_hash: [u8; 32],
    #[max_len(MAX_AGENT_ID)]
    pub agent_id: String,
    pub bump: u8,
    pub runs: u32,
    pub created_at: i64,
    pub _reserved: [u8; 32],
}
