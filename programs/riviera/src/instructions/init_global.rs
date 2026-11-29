use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{token_metadata_initialize, Mint, TokenAccount, TokenMetadataInitialize};

use crate::constants::*;
use crate::error::RivieraError;
use crate::state::{GlobalConfig, SeasonBoard};

#[derive(Accounts)]
pub struct InitGlobal<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + GlobalConfig::INIT_SPACE, seeds = [GLOBAL_SEED], bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(
        init,
        payer = admin,
        seeds = [MINT_SEED],
        bump,
        mint::decimals = CHIP_DECIMALS,
        mint::authority = global,
        mint::token_program = token_program,
        extensions::metadata_pointer::authority = global,
        extensions::metadata_pointer::metadata_address = mint,
    )]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        seeds = [RESERVE_SEED],
        bump,
        token::mint = mint,
        token::authority = global,
        token::token_program = token_program,
    )]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, seeds = [VAULT_SEED], bump)]
    pub vault: SystemAccount<'info>,
    #[account(init, payer = admin, space = 8 + SeasonBoard::INIT_SPACE, seeds = [SEASON_SEED, &1u16.to_le_bytes()], bump)]
    pub season_board: Box<Account<'info, SeasonBoard>>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn metadata_len(name: &str, symbol: &str, uri: &str) -> usize {
    4 + 32 + 32 + 4 + name.len() + 4 + symbol.len() + 4 + uri.len() + 4
}

pub fn handle_init_global(ctx: Context<InitGlobal>, name: String, symbol: String, uri: String) -> Result<()> {
    require!(name.len() <= 32 && symbol.len() <= 10 && uri.len() <= 200, RivieraError::StringTooLong);
    let now = Clock::get()?.unix_timestamp;
    let global = &mut ctx.accounts.global;
    global.admin = ctx.accounts.admin.key();
    global.mint = ctx.accounts.mint.key();
    global.reserve = ctx.accounts.reserve.key();
    global.vault = ctx.accounts.vault.key();
    global.badge_collection = Pubkey::default();
    global.status = STATUS_NORMAL;
    global.season = 1;
    global.bump = ctx.bumps.global;
    global.vault_bump = ctx.bumps.vault;
    global.mint_bump = ctx.bumps.mint;
    global.reserve_bump = ctx.bumps.reserve;

    let board = &mut ctx.accounts.season_board;
    board.season = 1;
    board.bump = ctx.bumps.season_board;
    board.started_at = now;

    let rent = Rent::get()?;
    let vault_min = rent.minimum_balance(0);
    if ctx.accounts.vault.lamports() < vault_min {
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer { from: ctx.accounts.admin.to_account_info(), to: ctx.accounts.vault.to_account_info() },
            ),
            vault_min - ctx.accounts.vault.lamports(),
        )?;
    }

    let mint_info = ctx.accounts.mint.to_account_info();
    let new_len = mint_info.data_len() + metadata_len(&name, &symbol, &uri);
    let needed = rent.minimum_balance(new_len).saturating_sub(mint_info.lamports());
    if needed > 0 {
        transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                Transfer { from: ctx.accounts.admin.to_account_info(), to: mint_info.clone() },
            ),
            needed,
        )?;
    }

    let bump = [ctx.accounts.global.bump];
    let seeds: &[&[u8]] = &[GLOBAL_SEED, &bump];
    let signer = &[seeds];
    token_metadata_initialize(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TokenMetadataInitialize {
                program_id: ctx.accounts.token_program.to_account_info(),
                metadata: mint_info.clone(),
                update_authority: ctx.accounts.global.to_account_info(),
                mint_authority: ctx.accounts.global.to_account_info(),
                mint: mint_info,
            },
            signer,
        ),
        name,
        symbol,
        uri,
    )?;
    Ok(())
}
