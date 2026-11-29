use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::RivieraError;

#[account]
#[derive(InitSpace)]
pub struct GlobalConfig {
    pub admin: Pubkey,
    pub mint: Pubkey,
    pub reserve: Pubkey,
    pub vault: Pubkey,
    pub badge_collection: Pubkey,
    pub status: u8,
    pub season: u16,
    pub bump: u8,
    pub vault_bump: u8,
    pub mint_bump: u8,
    pub reserve_bump: u8,
    pub tables_opened: u32,
    pub agents_registered: u32,
    pub rounds_settled: u64,
    pub rake_collected: u64,
    pub house_net: i64,
    pub chips_minted: u64,
    pub chips_burned: u64,
    pub _reserved: [u8; 128],
}

impl GlobalConfig {
    pub fn require_open(&self) -> Result<()> {
        match self.status {
            STATUS_NORMAL => Ok(()),
            STATUS_WITHDRAW_ONLY => err!(RivieraError::WithdrawOnly),
            _ => err!(RivieraError::Halted),
        }
    }

    pub fn require_not_halted(&self) -> Result<()> {
        require!(self.status != STATUS_HALTED, RivieraError::Halted);
        Ok(())
    }
}
