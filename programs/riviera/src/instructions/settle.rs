use anchor_lang::prelude::*;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{transfer_checked, Mint, TokenAccount, TransferChecked};

use crate::constants::*;
use crate::error::RivieraError;
use crate::events::HandSettled;
use crate::instructions::fair::reveal_into;
use crate::state::{GlobalConfig, Profile, SeasonBoard, Seat, Shoe, Table};

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct SettleArgs {
    pub round_id: u64,
    pub deltas: Vec<i64>,
    pub house_delta: i64,
    pub rake: u64,
    pub first_card: u16,
    pub last_card: u16,
    pub cards: Vec<u8>,
    pub summary_hash: [u8; 32],
    pub reveal: Option<[u8; 32]>,
}

#[derive(Accounts)]
pub struct RevealAndSettle<'info> {
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [TABLE_SEED, &table.table_id.to_le_bytes()], bump = table.bump)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, address = table.escrow)]
    pub escrow: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, address = global.reserve)]
    pub reserve: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(address = global.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, has_one = table, seeds = [SHOE_SEED, table.key().as_ref(), &shoe.shoe_id.to_le_bytes()], bump = shoe.bump)]
    pub shoe: Box<Account<'info, Shoe>>,
    #[account(mut, seeds = [SEASON_SEED, &global.season.to_le_bytes()], bump = season_board.bump)]
    pub season_board: Box<Account<'info, SeasonBoard>>,
    pub token_program: Program<'info, Token2022>,
}

fn move_tokens<'info>(
    from: &InterfaceAccount<'info, TokenAccount>,
    to: &InterfaceAccount<'info, TokenAccount>,
    mint: &InterfaceAccount<'info, Mint>,
    authority: AccountInfo<'info>,
    token_program: &Program<'info, Token2022>,
    seeds: &[&[u8]],
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    transfer_checked(
        CpiContext::new_with_signer(
            token_program.key(),
            TransferChecked { from: from.to_account_info(), mint: mint.to_account_info(), to: to.to_account_info(), authority },
            &[seeds],
        ),
        amount,
        CHIP_DECIMALS,
    )
}

pub fn check_zero_sum(deltas: &[i64], house_delta: i64, rake: u64) -> Result<()> {
    let total: i128 = deltas.iter().map(|d| i128::from(*d)).sum::<i128>() + i128::from(house_delta) + i128::from(rake);
    require!(total == 0, RivieraError::NotZeroSum);
    Ok(())
}

pub fn handle_reveal_and_settle<'info>(ctx: Context<'info, RevealAndSettle<'info>>, args: SettleArgs) -> Result<()> {
    ctx.accounts.global.require_not_halted()?;
    let table_key = ctx.accounts.table.key();
    require!(args.round_id > ctx.accounts.table.last_round, RivieraError::RoundAlreadySettled);
    require!(args.deltas.len() <= MAX_SEATS_PER_SETTLE, RivieraError::TooManySeats);
    require!(ctx.remaining_accounts.len() == args.deltas.len() * 2, RivieraError::BadRemainingAccounts);
    require!(ctx.accounts.shoe.status >= SHOE_LOCKED, RivieraError::WrongShoeState);
    check_zero_sum(&args.deltas, args.house_delta, args.rake)?;
    if ctx.accounts.table.game == GAME_POKER {
        require!(args.house_delta == 0 || ctx.accounts.table.house_plays, RivieraError::HouseAtPoker);
        require!(args.rake <= ctx.accounts.table.rake_cap, RivieraError::InvalidRake);
    } else {
        require!(args.rake == 0, RivieraError::InvalidRake);
    }
    if let Some(seed) = args.reveal {
        reveal_into(&mut ctx.accounts.shoe, seed)?;
    }
    ctx.accounts.shoe.rounds = ctx.accounts.shoe.rounds.saturating_add(1);

    let now = Clock::get()?.unix_timestamp;
    let season = ctx.accounts.global.season;
    let mut players = Vec::with_capacity(args.deltas.len());
    for (i, delta) in args.deltas.iter().enumerate() {
        let seat_info = &ctx.remaining_accounts[i * 2];
        let profile_info = &ctx.remaining_accounts[i * 2 + 1];
        let mut seat: Account<'info, Seat> = Account::try_from(seat_info)?;
        let mut profile: Account<'info, Profile> = Account::try_from(profile_info)?;
        require_keys_eq!(seat.table, table_key, RivieraError::SeatTableMismatch);
        require!(!players.contains(&seat.player), RivieraError::BadRemainingAccounts);
        require_keys_eq!(profile.player, seat.player, RivieraError::ProfileMismatch);
        let next = i128::from(seat.balance) + i128::from(*delta);
        require!(next >= 0, RivieraError::NegativeBalance);
        seat.balance = u64::try_from(next).map_err(|_| RivieraError::Overflow)?;
        seat.hands = seat.hands.saturating_add(1);
        profile.roll_season(season);
        profile.record_hand(*delta, now);
        if seat.balance > profile.best_balance {
            profile.best_balance = seat.balance;
        }
        ctx.accounts.season_board.upsert(profile.player, profile.season_net_cents, profile.season_hands);
        players.push(seat.player);
        seat.exit(&crate::ID)?;
        profile.exit(&crate::ID)?;
    }

    let table_id = ctx.accounts.table.table_id.to_le_bytes();
    let table_bump = [ctx.accounts.table.bump];
    let table_seeds: &[&[u8]] = &[TABLE_SEED, &table_id, &table_bump];
    let global_bump = [ctx.accounts.global.bump];
    let global_seeds: &[&[u8]] = &[GLOBAL_SEED, &global_bump];
    let to_house = u64::try_from(args.house_delta.max(0)).map_err(|_| RivieraError::Overflow)?
        .checked_add(args.rake)
        .ok_or(RivieraError::Overflow)?;
    let from_house = args.house_delta.min(0).unsigned_abs();
    if from_house > 0 {
        require!(ctx.accounts.reserve.amount >= from_house, RivieraError::ReserveInsufficient);
        move_tokens(&ctx.accounts.reserve, &ctx.accounts.escrow, &ctx.accounts.mint, ctx.accounts.global.to_account_info(), &ctx.accounts.token_program, global_seeds, from_house)?;
    }
    move_tokens(&ctx.accounts.escrow, &ctx.accounts.reserve, &ctx.accounts.mint, ctx.accounts.table.to_account_info(), &ctx.accounts.token_program, table_seeds, to_house)?;

    let player_sum: i128 = args.deltas.iter().map(|d| i128::from(*d)).sum();
    let table = &mut ctx.accounts.table;
    let escrow_total = i128::from(table.escrow_total) + player_sum;
    require!(escrow_total >= 0, RivieraError::NegativeBalance);
    table.escrow_total = u64::try_from(escrow_total).map_err(|_| RivieraError::Overflow)?;
    table.last_round = args.round_id;
    table.rounds_settled = table.rounds_settled.saturating_add(1);
    table.rake_total = table.rake_total.saturating_add(args.rake);
    table.house_net = table.house_net.saturating_add(args.house_delta);
    table.last_settled_at = now;
    ctx.accounts.escrow.reload()?;
    require!(ctx.accounts.escrow.amount == table.escrow_total, RivieraError::NotZeroSum);

    let global = &mut ctx.accounts.global;
    global.rounds_settled = global.rounds_settled.saturating_add(1);
    global.rake_collected = global.rake_collected.saturating_add(args.rake);
    global.house_net = global.house_net.saturating_add(args.house_delta);

    emit!(HandSettled {
        table: table_key,
        game: table.game,
        round_id: args.round_id,
        shoe_id: ctx.accounts.shoe.shoe_id,
        players,
        deltas: args.deltas,
        house_delta: args.house_delta,
        rake: args.rake,
        first_card: args.first_card,
        last_card: args.last_card,
        cards: args.cards,
        summary_hash: args.summary_hash,
    });
    Ok(())
}
