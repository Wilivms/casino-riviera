use anchor_lang::prelude::*;
use mpl_core::instructions::{CreateCollectionV2CpiBuilder, CreateV2CpiBuilder};

use crate::constants::*;
use crate::error::RivieraError;
use crate::events::{BadgeAwarded, QualityRecorded};
use crate::state::{GlobalConfig, Profile};

#[derive(Accounts)]
pub struct RecordQuality<'info> {
    #[account(address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Account<'info, GlobalConfig>,
    #[account(mut, seeds = [PROFILE_SEED, profile.player.as_ref()], bump = profile.bump)]
    pub profile: Account<'info, Profile>,
}

pub fn handle_record_quality(ctx: Context<RecordQuality>, good: u32, total: u32, ev_loss_cents: u64) -> Result<()> {
    require!(good <= total, RivieraError::InvalidLimits);
    let p = &mut ctx.accounts.profile;
    p.good_decisions = p.good_decisions.saturating_add(good);
    p.total_decisions = p.total_decisions.saturating_add(total);
    p.ev_loss_cents = p.ev_loss_cents.saturating_add(ev_loss_cents);
    p.quality_bps = if p.total_decisions == 0 {
        0
    } else {
        u16::try_from(u64::from(p.good_decisions) * 10_000 / u64::from(p.total_decisions)).unwrap_or(10_000)
    };
    p.updated_at = Clock::get()?.unix_timestamp;
    emit!(QualityRecorded { player: p.player, good, total, ev_loss_cents, quality_bps: p.quality_bps });
    Ok(())
}

#[derive(Accounts)]
pub struct CreateBadgeCollection<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(mut, seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    /// CHECK: Metaplex Core collection; created by the CPI or constrained to the configured collection.
    #[account(mut, seeds = [COLLECTION_SEED], bump)]
    pub collection: UncheckedAccount<'info>,
    /// CHECK: address constrained to the Metaplex Core program id.
    #[account(address = MPL_CORE_ID)]
    pub mpl_core: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_create_badge_collection(ctx: Context<CreateBadgeCollection>, name: String, uri: String) -> Result<()> {
    require!(name.len() <= 32 && uri.len() <= 200, RivieraError::StringTooLong);
    let bump = [ctx.bumps.collection];
    let seeds: &[&[u8]] = &[COLLECTION_SEED, &bump];
    CreateCollectionV2CpiBuilder::new(&ctx.accounts.mpl_core.to_account_info())
        .collection(&ctx.accounts.collection.to_account_info())
        .update_authority(Some(&ctx.accounts.global.to_account_info()))
        .payer(&ctx.accounts.admin.to_account_info())
        .system_program(&ctx.accounts.system_program.to_account_info())
        .name(name)
        .uri(uri)
        .invoke_signed(&[seeds])?;
    ctx.accounts.global.badge_collection = ctx.accounts.collection.key();
    Ok(())
}

#[derive(Accounts)]
#[instruction(badge_id: u8)]
pub struct AwardBadge<'info> {
    #[account(mut, address = global.admin @ RivieraError::NotAdmin)]
    pub admin: Signer<'info>,
    #[account(seeds = [GLOBAL_SEED], bump = global.bump)]
    pub global: Box<Account<'info, GlobalConfig>>,
    #[account(mut, seeds = [PROFILE_SEED, profile.player.as_ref()], bump = profile.bump)]
    pub profile: Box<Account<'info, Profile>>,
    /// CHECK: badge owner, constrained to the profile player.
    #[account(address = profile.player)]
    pub player: UncheckedAccount<'info>,
    /// CHECK: badge asset PDA, created by the Metaplex Core CPI.
    #[account(mut, seeds = [BADGE_SEED, profile.player.as_ref(), &[badge_id]], bump)]
    pub asset: UncheckedAccount<'info>,
    /// CHECK: Metaplex Core collection; created by the CPI or constrained to the configured collection.
    #[account(mut, address = global.badge_collection @ RivieraError::NoBadgeCollection)]
    pub collection: UncheckedAccount<'info>,
    /// CHECK: address constrained to the Metaplex Core program id.
    #[account(address = MPL_CORE_ID)]
    pub mpl_core: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

pub fn handle_award_badge(ctx: Context<AwardBadge>, badge_id: u8, name: String, uri: String) -> Result<()> {
    require!(badge_id < 64, RivieraError::BadgeOutOfRange);
    require!(name.len() <= 32 && uri.len() <= 200, RivieraError::StringTooLong);
    require!(ctx.accounts.global.badge_collection != Pubkey::default(), RivieraError::NoBadgeCollection);
    let bit = 1u64 << badge_id;
    require!(ctx.accounts.profile.badges & bit == 0, RivieraError::BadgeAlreadyAwarded);
    let player = ctx.accounts.profile.player;
    let asset_bump = [ctx.bumps.asset];
    let id = [badge_id];
    let asset_seeds: &[&[u8]] = &[BADGE_SEED, player.as_ref(), &id, &asset_bump];
    let global_bump = [ctx.accounts.global.bump];
    let global_seeds: &[&[u8]] = &[GLOBAL_SEED, &global_bump];
    CreateV2CpiBuilder::new(&ctx.accounts.mpl_core.to_account_info())
        .asset(&ctx.accounts.asset.to_account_info())
        .collection(Some(&ctx.accounts.collection.to_account_info()))
        .authority(Some(&ctx.accounts.global.to_account_info()))
        .payer(&ctx.accounts.admin.to_account_info())
        .owner(Some(&ctx.accounts.player.to_account_info()))
        .system_program(&ctx.accounts.system_program.to_account_info())
        .name(name.clone())
        .uri(uri)
        .invoke_signed(&[asset_seeds, global_seeds])?;
    ctx.accounts.profile.badges |= bit;
    emit!(BadgeAwarded { player, badge_id, asset: ctx.accounts.asset.key(), name });
    Ok(())
}
