use anchor_lang::prelude::*;
use solana_sha256_hasher::hash;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TransferChecked};

use crate::constants::*;
use crate::error::RivieraError;
use crate::events::{AgentRegistered, SessionProved};
use crate::state::{Agent, GlobalConfig, Profile, MAX_AGENT_ID};

fn init_profile(profile: &mut Profile, player: Pubkey, kind: u8, bump: u8, season: u16) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    profile.player = player;
    profile.kind = kind;
    profile.bump = bump;
    profile.season = season;
    profile.created_at = now;
    profile.updated_at = now;
    Ok(())
}

#[derive(Accounts)]
pub struct CreateProfile<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Account<'info, GlobalConfig>,
    #[account(init, payer = player, space = 8 + Profile::INIT_SPACE, seeds = [PROFILE_SEED, player.key().as_ref()], bump)]
    pub profile: Account<'info, Profile>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_profile(ctx: Context<CreateProfile>) -> Result<()> {
    let season = ctx.accounts.global.season;
    init_profile(&mut ctx.accounts.profile, ctx.accounts.player.key(), KIND_HUMAN, ctx.bumps.profile, season)
}

#[derive(Accounts)]
#[instruction(agent_id: String, key_hash: [u8; 32])]
pub struct RegisterAgent<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(init, payer = admin, space = 8 + Agent::INIT_SPACE, seeds = [AGENT_SEED, &key_hash], bump)]
    pub agent: Box<Account<'info, Agent>>,
    #[account(init, payer = admin, space = 8 + Profile::INIT_SPACE, seeds = [PROFILE_SEED, agent.key().as_ref()], bump)]
    pub profile: Box<Account<'info, Profile>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        associated_token::mint = mint,
        associated_token::authority = agent,
        associated_token::token_program = token_program,
    )]
    pub agent_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

pub fn handle_register_agent(ctx: Context<RegisterAgent>, agent_id: String, key_hash: [u8; 32]) -> Result<()> {
    require!(!agent_id.is_empty() && agent_id.len() <= MAX_AGENT_ID, RivieraError::AgentIdTooLong);
    require!(hash(agent_id.as_bytes()).to_bytes() == key_hash, RivieraError::AgentIdTooLong);
    let agent_key = ctx.accounts.agent.key();
    let agent = &mut ctx.accounts.agent;
    agent.key_hash = key_hash;
    agent.agent_id = agent_id.clone();
    agent.bump = ctx.bumps.agent;
    agent.created_at = Clock::get()?.unix_timestamp;
    let season = ctx.accounts.global.season;
    init_profile(&mut ctx.accounts.profile, agent_key, KIND_AGENT, ctx.bumps.profile, season)?;
    let global = &mut ctx.accounts.global;
    global.agents_registered = global.agents_registered.saturating_add(1);
    emit!(AgentRegistered { agent: agent_key, agent_id });
    Ok(())
}

#[derive(Accounts)]
pub struct AgentFunds<'info> {
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [AGENT_SEED, &agent.key_hash], bump = agent.bump)]
    pub agent: Box<Account<'info, Agent>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, address = global.reserve)]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = agent,
        associated_token::token_program = token_program,
    )]
    pub agent_token: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
}

pub fn handle_fund_agent(ctx: Context<AgentFunds>, amount: u64) -> Result<()> {
    ctx.accounts.global.require_open()?;
    require!(amount > 0, RivieraError::ZeroAmount);
    require!(ctx.accounts.reserve.amount >= amount, RivieraError::ReserveInsufficient);
    let bump = [ctx.accounts.global.bump];
    let seeds: &[&[u8]] = &[GLOBAL_SEED, &bump];
    transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.reserve.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.agent_token.to_account_info(),
                authority: ctx.accounts.global.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        CHIP_DECIMALS,
    )?;
    let agent = &mut ctx.accounts.agent;
    agent.runs = agent.runs.saturating_add(1);
    Ok(())
}

pub fn handle_sweep_agent(ctx: Context<AgentFunds>) -> Result<()> {
    let amount = ctx.accounts.agent_token.amount;
    if amount == 0 {
        return Ok(());
    }
    let hash = ctx.accounts.agent.key_hash;
    let bump = [ctx.accounts.agent.bump];
    let seeds: &[&[u8]] = &[AGENT_SEED, &hash, &bump];
    transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.agent_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.reserve.to_account_info(),
                authority: ctx.accounts.agent.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        CHIP_DECIMALS,
    )
}

#[derive(Accounts)]
pub struct ProveSession<'info> {
    pub player: Signer<'info>,
}

pub fn handle_prove_session(ctx: Context<ProveSession>, nonce: [u8; 32]) -> Result<()> {
    emit!(SessionProved { player: ctx.accounts.player.key(), nonce, slot: Clock::get()?.slot });
    Ok(())
}
