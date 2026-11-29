use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TransferChecked};

use crate::constants::*;
use crate::error::RivieraError;
use crate::events::{SeatChanged, TableOpened};
use crate::state::{Agent, GlobalConfig, Profile, Seat, Table};

#[derive(Accounts)]
#[instruction(table_id: u32)]
pub struct OpenTable<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(init, payer = admin, space = 8 + Table::INIT_SPACE, seeds = [TABLE_SEED, &table_id.to_le_bytes()], bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(
        init,
        payer = admin,
        seeds = [ESCROW_SEED, table.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = table,
        token::token_program = token_program,
    )]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct TableParams {
    pub game: u8,
    pub max_seats: u8,
    pub min_buy_in: u64,
    pub max_buy_in: u64,
    pub rake_bps: u16,
    pub rake_cap: u64,
    pub house_plays: bool,
}

pub fn handle_open_table(ctx: Context<OpenTable>, table_id: u32, params: TableParams) -> Result<()> {
    require!(params.game <= GAME_POKER, RivieraError::UnknownGame);
    require!(params.max_seats >= 1 && params.max_seats <= MAX_SEATS_PER_SETTLE as u8, RivieraError::InvalidLimits);
    require!(params.min_buy_in > 0 && params.min_buy_in <= params.max_buy_in, RivieraError::InvalidLimits);
    require!(u64::from(params.rake_bps) <= MAX_RAKE_BPS, RivieraError::InvalidRake);
    require!(params.game == GAME_POKER || params.rake_bps == 0, RivieraError::InvalidRake);
    let now = Clock::get()?.unix_timestamp;
    let table = &mut ctx.accounts.table;
    table.table_id = table_id;
    table.game = params.game;
    table.bump = ctx.bumps.table;
    table.escrow_bump = ctx.bumps.escrow;
    table.open = true;
    table.max_seats = params.max_seats;
    table.rake_bps = params.rake_bps;
    table.house_plays = params.house_plays || params.game != GAME_POKER;
    table.rake_cap = params.rake_cap;
    table.min_buy_in = params.min_buy_in;
    table.max_buy_in = params.max_buy_in;
    table.escrow = ctx.accounts.escrow.key();
    table.last_settled_at = now;
    table.created_at = now;
    let global = &mut ctx.accounts.global;
    global.tables_opened = global.tables_opened.saturating_add(1);
    emit!(TableOpened { table: table.key(), table_id, game: params.game });
    Ok(())
}

#[derive(Accounts)]
pub struct SetTableOpen<'info> {
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Account<'info, GlobalConfig>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Account<'info, Table>,
}

pub fn handle_set_table_open(ctx: Context<SetTableOpen>, open: bool) -> Result<()> {
    ctx.accounts.table.open = open;
    Ok(())
}

fn check_join(global: &GlobalConfig, table: &Table, amount: u64) -> Result<()> {
    global.require_open()?;
    require!(table.open, RivieraError::TableClosed);
    require!(table.seated < table.max_seats, RivieraError::TableFull);
    require!(amount >= table.min_buy_in && amount <= table.max_buy_in, RivieraError::BuyInOutOfRange);
    Ok(())
}

fn fill_seat(seat: &mut Seat, table: Pubkey, player: Pubkey, kind: u8, bump: u8, amount: u64) -> Result<()> {
    seat.table = table;
    seat.player = player;
    seat.kind = kind;
    seat.bump = bump;
    seat.balance = amount;
    seat.bought_in = amount;
    seat.joined_at = Clock::get()?.unix_timestamp;
    Ok(())
}

#[derive(Accounts)]
pub struct JoinTable<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [PROFILE_SEED, player.key().as_ref()], bump = profile.bump)]
    pub profile: Box<Account<'info, Profile>>,
    #[account(init, payer = player, space = 8 + Seat::INIT_SPACE, seeds = [SEAT_SEED, table.key().as_ref(), player.key().as_ref()], bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = player, token::token_program = token_program)]
    pub player_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn handle_join_table(ctx: Context<JoinTable>, amount: u64) -> Result<()> {
    check_join(&ctx.accounts.global, &ctx.accounts.table, amount)?;
    transfer_checked(
        CpiContext::new(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.player_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.escrow.to_account_info(),
                authority: ctx.accounts.player.to_account_info(),
            },
        ),
        amount,
        CHIP_DECIMALS,
    )?;
    let table_key = ctx.accounts.table.key();
    fill_seat(&mut ctx.accounts.seat, table_key, ctx.accounts.player.key(), KIND_HUMAN, ctx.bumps.seat, amount)?;
    let table = &mut ctx.accounts.table;
    table.seated = table.seated.saturating_add(1);
    table.escrow_total = table.escrow_total.checked_add(amount).ok_or(RivieraError::Overflow)?;
    emit!(SeatChanged { table: table_key, player: ctx.accounts.player.key(), balance: amount, joined: true });
    Ok(())
}

#[derive(Accounts)]
pub struct JoinTableAgent<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [AGENT_SEED, &agent.key_hash], bump = agent.bump)]
    pub agent: Box<Account<'info, Agent>>,
    #[account(init, payer = admin, space = 8 + Seat::INIT_SPACE, seeds = [SEAT_SEED, table.key().as_ref(), agent.key().as_ref()], bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = agent, token::token_program = token_program)]
    pub agent_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub system_program: Program<'info, System>,
}

pub fn handle_join_table_agent(ctx: Context<JoinTableAgent>, amount: u64) -> Result<()> {
    check_join(&ctx.accounts.global, &ctx.accounts.table, amount)?;
    let hash = ctx.accounts.agent.key_hash;
    let bump = [ctx.accounts.agent.bump];
    let seeds: &[&[u8]] = &[AGENT_SEED, &hash, &bump];
    transfer_checked(
        CpiContext::new_with_signer(
            ctx.accounts.token_program.key(),
            TransferChecked {
                from: ctx.accounts.agent_token.to_account_info(),
                mint: ctx.accounts.mint.to_account_info(),
                to: ctx.accounts.escrow.to_account_info(),
                authority: ctx.accounts.agent.to_account_info(),
            },
            &[seeds],
        ),
        amount,
        CHIP_DECIMALS,
    )?;
    let table_key = ctx.accounts.table.key();
    let agent_key = ctx.accounts.agent.key();
    fill_seat(&mut ctx.accounts.seat, table_key, agent_key, KIND_AGENT, ctx.bumps.seat, amount)?;
    let table = &mut ctx.accounts.table;
    table.seated = table.seated.saturating_add(1);
    table.escrow_total = table.escrow_total.checked_add(amount).ok_or(RivieraError::Overflow)?;
    emit!(SeatChanged { table: table_key, player: agent_key, balance: amount, joined: true });
    Ok(())
}

fn pay_out<'info>(
    table: &mut Account<'info, Table>,
    escrow: &InterfaceAccount<'info, TokenAccount>,
    to: &InterfaceAccount<'info, TokenAccount>,
    mint: &InterfaceAccount<'info, Mint>,
    token_program: &Program<'info, Token2022>,
    amount: u64,
) -> Result<()> {
    if amount > 0 {
        let id = table.table_id.to_le_bytes();
        let bump = [table.bump];
        let seeds: &[&[u8]] = &[TABLE_SEED, &id, &bump];
        transfer_checked(
            CpiContext::new_with_signer(
                token_program.key(),
                TransferChecked {
                    from: escrow.to_account_info(),
                    mint: mint.to_account_info(),
                    to: to.to_account_info(),
                    authority: table.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            CHIP_DECIMALS,
        )?;
    }
    table.seated = table.seated.saturating_sub(1);
    table.escrow_total = table.escrow_total.checked_sub(amount).ok_or(RivieraError::Overflow)?;
    Ok(())
}

#[derive(Accounts)]
pub struct LeaveTable<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, close = player, has_one = player, has_one = table, seeds = [SEAT_SEED, table.key().as_ref(), player.key().as_ref()], bump = seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = player, token::token_program = token_program)]
    pub player_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
}

pub fn handle_leave_table(ctx: Context<LeaveTable>) -> Result<()> {
    ctx.accounts.global.require_not_halted()?;
    let amount = ctx.accounts.seat.balance;
    pay_out(&mut ctx.accounts.table, &ctx.accounts.escrow, &ctx.accounts.player_token, &ctx.accounts.mint, &ctx.accounts.token_program, amount)?;
    emit!(SeatChanged { table: ctx.accounts.table.key(), player: ctx.accounts.player.key(), balance: amount, joined: false });
    Ok(())
}

#[derive(Accounts)]
pub struct ForceLeaveTable<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, close = player, has_one = player, has_one = table, seeds = [SEAT_SEED, table.key().as_ref(), player.key().as_ref()], bump = seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = player, token::token_program = token_program)]
    pub player_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
}

pub fn handle_force_leave_table(ctx: Context<ForceLeaveTable>) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    let idle_since = ctx.accounts.table.last_settled_at.max(ctx.accounts.seat.joined_at);
    require!(now - idle_since >= FORCE_LEAVE_AFTER_SECS, RivieraError::ForceLeaveTooEarly);
    let amount = ctx.accounts.seat.balance;
    pay_out(&mut ctx.accounts.table, &ctx.accounts.escrow, &ctx.accounts.player_token, &ctx.accounts.mint, &ctx.accounts.token_program, amount)?;
    emit!(SeatChanged { table: ctx.accounts.table.key(), player: ctx.accounts.player.key(), balance: amount, joined: false });
    Ok(())
}

#[derive(Accounts)]
pub struct LeaveTableAgent<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [AGENT_SEED, &agent.key_hash], bump = agent.bump)]
    pub agent: Box<Account<'info, Agent>>,
    #[account(mut, close = admin, has_one = table, constraint = seat.player == agent.key() @ RivieraError::SeatTableMismatch, seeds = [SEAT_SEED, table.key().as_ref(), agent.key().as_ref()], bump = seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = agent, token::token_program = token_program)]
    pub agent_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
}

pub fn handle_leave_table_agent(ctx: Context<LeaveTableAgent>) -> Result<()> {
    let amount = ctx.accounts.seat.balance;
    pay_out(&mut ctx.accounts.table, &ctx.accounts.escrow, &ctx.accounts.agent_token, &ctx.accounts.mint, &ctx.accounts.token_program, amount)?;
    emit!(SeatChanged { table: ctx.accounts.table.key(), player: ctx.accounts.agent.key(), balance: amount, joined: false });
    Ok(())
}

#[derive(Accounts)]
pub struct CashoutPlayer<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    /// CHECK: the human player who owns the seat; receives the seat rent and must match the seat.
    #[account(mut, address = seat.player @ RivieraError::SeatTableMismatch)]
    pub player: UncheckedAccount<'info>,
    #[account(mut, close = player, has_one = table, constraint = seat.kind == KIND_HUMAN @ RivieraError::SeatTableMismatch, seeds = [SEAT_SEED, table.key().as_ref(), seat.player.as_ref()], bump = seat.bump)]
    pub seat: Box<Account<'info, Seat>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, token::mint = mint, token::authority = player, token::token_program = token_program)]
    pub player_token: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
}

pub fn handle_cashout_player(ctx: Context<CashoutPlayer>) -> Result<()> {
    let amount = ctx.accounts.seat.balance;
    pay_out(&mut ctx.accounts.table, &ctx.accounts.escrow, &ctx.accounts.player_token, &ctx.accounts.mint, &ctx.accounts.token_program, amount)?;
    emit!(SeatChanged { table: ctx.accounts.table.key(), player: ctx.accounts.player.key(), balance: amount, joined: false });
    Ok(())
}
