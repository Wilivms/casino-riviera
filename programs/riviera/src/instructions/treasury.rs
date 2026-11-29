use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer, Transfer};
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{burn, mint_to, Burn, Mint, MintTo, TokenAccount};

use crate::constants::*;
use crate::error::RivieraError;
use crate::events::{ChipsBought, ChipsSold, HouseFunded};
use crate::state::GlobalConfig;

pub fn assert_backed(vault: &AccountInfo, mint: &mut InterfaceAccount<Mint>) -> Result<()> {
    mint.reload()?;
    let needed = mint
        .supply
        .checked_mul(LAMPORTS_PER_CENT)
        .and_then(|v| v.checked_add(Rent::get().ok()?.minimum_balance(0)))
        .ok_or(RivieraError::Overflow)?;
    require!(vault.lamports() >= needed, RivieraError::VaultInsufficient);
    Ok(())
}

#[derive(Accounts)]
pub struct BuyChips<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED], bump = global.vault_bump)]
    pub vault: SystemAccount<'info>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = buyer,
        associated_token::token_program = token_program,
    )]
    pub buyer_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_buy_chips(ctx: Context<BuyChips>, lamports: u64) -> Result<()> {
    ctx.accounts.global.require_open()?;
    require!(lamports >= MIN_BUY_LAMPORTS, RivieraError::AmountTooSmall);
    let amount = lamports / LAMPORTS_PER_CENT;
    let paid = amount.checked_mul(LAMPORTS_PER_CENT).ok_or(RivieraError::Overflow)?;
    transfer(
        CpiContext::new(
            ctx.accounts.system_program.key(),
            Transfer { from: ctx.accounts.buyer.to_account_info(), to: ctx.accounts.vault.to_account_info() },
        ),
        paid,
    )?;
    let bump = [ctx.accounts.global.bump];
    let seeds: &[&[u8]] = &[GLOBAL_SEED, &bump];
    mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.buyer_token.to_account_info(),
                authority: ctx.accounts.global.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    let global = &mut ctx.accounts.global;
    global.chips_minted = global.chips_minted.checked_add(amount).ok_or(RivieraError::Overflow)?;
    assert_backed(&ctx.accounts.vault.to_account_info(), &mut ctx.accounts.mint)?;
    emit!(ChipsBought { buyer: ctx.accounts.buyer.key(), lamports: paid, amount });
    Ok(())
}

#[derive(Accounts)]
pub struct SellChips<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED], bump = global.vault_bump)]
    pub vault: SystemAccount<'info>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = seller,
        associated_token::token_program = token_program,
    )]
    pub seller_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn pay_from_vault<'info>(
    vault: &SystemAccount<'info>,
    to: AccountInfo<'info>,
    system_program: &Program<'info, System>,
    vault_bump: u8,
    lamports: u64,
) -> Result<()> {
    let bump = [vault_bump];
    let seeds: &[&[u8]] = &[VAULT_SEED, &bump];
    transfer(
        CpiContext::new_with_signer(system_program.key(), Transfer { from: vault.to_account_info(), to }, &[seeds]),
        lamports,
    )
}

pub fn handle_sell_chips(ctx: Context<SellChips>, amount: u64) -> Result<()> {
    ctx.accounts.global.require_not_halted()?;
    require!(amount > 0, RivieraError::ZeroAmount);
    burn(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.mint.to_account_info(),
                from: ctx.accounts.seller_token.to_account_info(),
                authority: ctx.accounts.seller.to_account_info(),
            },
        ),
        amount,
    )?;
    let lamports = amount.checked_mul(LAMPORTS_PER_CENT).ok_or(RivieraError::Overflow)?;
    pay_from_vault(&ctx.accounts.vault, ctx.accounts.seller.to_account_info(), &ctx.accounts.system_program, ctx.accounts.global.vault_bump, lamports)?;
    let global = &mut ctx.accounts.global;
    global.chips_burned = global.chips_burned.checked_add(amount).ok_or(RivieraError::Overflow)?;
    assert_backed(&ctx.accounts.vault.to_account_info(), &mut ctx.accounts.mint)?;
    emit!(ChipsSold { seller: ctx.accounts.seller.key(), lamports, amount });
    Ok(())
}

#[derive(Accounts)]
pub struct HouseTreasury<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED], bump = global.vault_bump)]
    pub vault: SystemAccount<'info>,
    #[account(mut, address = global.reserve)]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn handle_fund_house(ctx: Context<HouseTreasury>, lamports: u64) -> Result<()> {
    require!(lamports >= MIN_BUY_LAMPORTS, RivieraError::AmountTooSmall);
    let amount = lamports / LAMPORTS_PER_CENT;
    let paid = amount * LAMPORTS_PER_CENT;
    transfer(
        CpiContext::new(
            ctx.accounts.system_program.key(),
            Transfer { from: ctx.accounts.admin.to_account_info(), to: ctx.accounts.vault.to_account_info() },
        ),
        paid,
    )?;
    let bump = [ctx.accounts.global.bump];
    let seeds: &[&[u8]] = &[GLOBAL_SEED, &bump];
    mint_to(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            MintTo {
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.reserve.to_account_info(),
                authority: ctx.accounts.global.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    let global = &mut ctx.accounts.global;
    global.chips_minted = global.chips_minted.checked_add(amount).ok_or(RivieraError::Overflow)?;
    assert_backed(&ctx.accounts.vault.to_account_info(), &mut ctx.accounts.mint)?;
    emit!(HouseFunded { lamports: paid, amount });
    Ok(())
}

pub fn handle_house_withdraw(ctx: Context<HouseTreasury>, amount: u64) -> Result<()> {
    require!(amount > 0, RivieraError::ZeroAmount);
    require!(ctx.accounts.reserve.amount >= amount, RivieraError::ReserveInsufficient);
    let bump = [ctx.accounts.global.bump];
    let seeds: &[&[u8]] = &[GLOBAL_SEED, &bump];
    burn(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            Burn {
                mint: ctx.accounts.mint.to_account_info(),
                from: ctx.accounts.reserve.to_account_info(),
                authority: ctx.accounts.global.to_account_info(),
            },
            &[seeds],
        ),
        amount,
    )?;
    let lamports = amount.checked_mul(LAMPORTS_PER_CENT).ok_or(RivieraError::Overflow)?;
    pay_from_vault(&ctx.accounts.vault, ctx.accounts.admin.to_account_info(), &ctx.accounts.system_program, ctx.accounts.global.vault_bump, lamports)?;
    let global = &mut ctx.accounts.global;
    global.chips_burned = global.chips_burned.checked_add(amount).ok_or(RivieraError::Overflow)?;
    assert_backed(&ctx.accounts.vault.to_account_info(), &mut ctx.accounts.mint)?;
    Ok(())
}
