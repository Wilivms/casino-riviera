use anchor_lang::prelude::*;

use crate::constants::*;
use crate::error::RivieraError;
use crate::state::{GlobalConfig, SeasonBoard};

#[derive(Accounts)]
pub struct SetStatus<'info> {
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Account<'info, GlobalConfig>,
}

pub fn handle_set_status(ctx: Context<SetStatus>, status: u8) -> Result<()> {
    require!(status <= STATUS_WITHDRAW_ONLY, RivieraError::Halted);
    ctx.accounts.global.status = status;
    Ok(())
}

#[derive(Accounts)]
#[instruction(season: u16)]
pub struct StartSeason<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Account<'info, GlobalConfig>,
    #[account(init, payer = admin, space = 8 + SeasonBoard::INIT_SPACE, seeds = [SEASON_SEED, &season.to_le_bytes()], bump)]
    pub season_board: Account<'info, SeasonBoard>,
    pub system_program: Program<'info, System>,
}

pub fn handle_start_season(ctx: Context<StartSeason>, season: u16) -> Result<()> {
    require!(season == ctx.accounts.global.season.checked_add(1).ok_or(RivieraError::Overflow)?, RivieraError::WrongSeason);
    ctx.accounts.global.season = season;
    let board = &mut ctx.accounts.season_board;
    board.season = season;
    board.bump = ctx.bumps.season_board;
    board.started_at = Clock::get()?.unix_timestamp;
    Ok(())
}
