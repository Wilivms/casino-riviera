use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{token_metadata_update_field, Mint, TokenMetadataUpdateField};
use anchor_spl::compat::spl_token_metadata_interface::state::Field;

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

#[derive(Accounts)]
pub struct UpdateChipUri<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Account<'info, GlobalConfig>,
    #[account(mut, address = global.mint)]
    pub mint: InterfaceAccount<'info, Mint>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn handle_update_chip_uri(ctx: Context<UpdateChipUri>, uri: String) -> Result<()> {
    require!(uri.len() <= 200, RivieraError::StringTooLong);
    let mint_info = ctx.accounts.mint.to_account_info();
    let rent = Rent::get()?;
    let needed = rent.minimum_balance(mint_info.data_len() + uri.len()).saturating_sub(mint_info.lamports());
    if needed > 0 {
        anchor_lang::system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                anchor_lang::system_program::Transfer { from: ctx.accounts.admin.to_account_info(), to: mint_info.clone() },
            ),
            needed,
        )?;
    }
    let bump = [ctx.accounts.global.bump];
    let seeds: &[&[u8]] = &[GLOBAL_SEED, &bump];
    token_metadata_update_field(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TokenMetadataUpdateField {
                program_id: ctx.accounts.token_program.to_account_info(),
                metadata: mint_info,
                update_authority: ctx.accounts.global.to_account_info(),
            },
            &[seeds],
        ),
        Field::Uri,
        uri,
    )
}
