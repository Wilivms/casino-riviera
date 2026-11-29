pub mod constants;
pub mod error;
pub mod events;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("5ufpVWpRqqbW4TWV7opq9mctpNEyKhMBFDCTB9NoS8TG");

#[program]
pub mod riviera {
    use super::*;

    pub fn init_global(ctx: Context<InitGlobal>, name: String, symbol: String, uri: String) -> Result<()> {
        instructions::init_global::handle_init_global(ctx, name, symbol, uri)
    }

    pub fn set_status(ctx: Context<SetStatus>, status: u8) -> Result<()> {
        instructions::admin::handle_set_status(ctx, status)
    }

    pub fn update_chip_uri(ctx: Context<UpdateChipUri>, uri: String) -> Result<()> {
        instructions::admin::handle_update_chip_uri(ctx, uri)
    }

    pub fn start_season(ctx: Context<StartSeason>, season: u16) -> Result<()> {
        instructions::admin::handle_start_season(ctx, season)
    }

    pub fn buy_chips(ctx: Context<BuyChips>, lamports: u64) -> Result<()> {
        instructions::treasury::handle_buy_chips(ctx, lamports)
    }

    pub fn sell_chips(ctx: Context<SellChips>, amount: u64) -> Result<()> {
        instructions::treasury::handle_sell_chips(ctx, amount)
    }

    pub fn fund_house(ctx: Context<HouseTreasury>, lamports: u64) -> Result<()> {
        instructions::treasury::handle_fund_house(ctx, lamports)
    }

    pub fn house_withdraw(ctx: Context<HouseTreasury>, amount: u64) -> Result<()> {
        instructions::treasury::handle_house_withdraw(ctx, amount)
    }

    pub fn create_profile(ctx: Context<CreateProfile>) -> Result<()> {
        instructions::players::handle_create_profile(ctx)
    }

    pub fn register_agent(ctx: Context<RegisterAgent>, agent_id: String, key_hash: [u8; 32]) -> Result<()> {
        instructions::players::handle_register_agent(ctx, agent_id, key_hash)
    }

    pub fn fund_agent(ctx: Context<AgentFunds>, amount: u64) -> Result<()> {
        instructions::players::handle_fund_agent(ctx, amount)
    }

    pub fn sweep_agent(ctx: Context<AgentFunds>) -> Result<()> {
        instructions::players::handle_sweep_agent(ctx)
    }

    pub fn open_table(ctx: Context<OpenTable>, table_id: u32, params: TableParams) -> Result<()> {
        instructions::tables::handle_open_table(ctx, table_id, params)
    }

    pub fn set_table_open(ctx: Context<SetTableOpen>, open: bool) -> Result<()> {
        instructions::tables::handle_set_table_open(ctx, open)
    }

    pub fn join_table(ctx: Context<JoinTable>, amount: u64) -> Result<()> {
        instructions::tables::handle_join_table(ctx, amount)
    }

    pub fn join_table_agent(ctx: Context<JoinTableAgent>, amount: u64) -> Result<()> {
        instructions::tables::handle_join_table_agent(ctx, amount)
    }

    pub fn leave_table(ctx: Context<LeaveTable>) -> Result<()> {
        instructions::tables::handle_leave_table(ctx)
    }

    pub fn cashout_player(ctx: Context<CashoutPlayer>) -> Result<()> {
        instructions::tables::handle_cashout_player(ctx)
    }

    pub fn prove_session(ctx: Context<ProveSession>, nonce: [u8; 32]) -> Result<()> {
        instructions::players::handle_prove_session(ctx, nonce)
    }

    pub fn force_leave_table(ctx: Context<ForceLeaveTable>) -> Result<()> {
        instructions::tables::handle_force_leave_table(ctx)
    }

    pub fn leave_table_agent(ctx: Context<LeaveTableAgent>) -> Result<()> {
        instructions::tables::handle_leave_table_agent(ctx)
    }

    pub fn commit_shuffle(ctx: Context<CommitShuffle>, shoe_id: u64, commitment: [u8; 32], decks: u8) -> Result<()> {
        instructions::fair::handle_commit_shuffle(ctx, shoe_id, commitment, decks)
    }

    pub fn commit_shuffle_vrf(ctx: Context<CommitShuffleVrf>, shoe_id: u64, commitment: [u8; 32], decks: u8) -> Result<()> {
        instructions::fair::handle_commit_shuffle_vrf(ctx, shoe_id, commitment, decks)
    }

    pub fn lock_entropy(ctx: Context<LockEntropy>) -> Result<()> {
        instructions::fair::handle_lock_entropy(ctx)
    }

    pub fn reveal_shuffle(ctx: Context<RevealShuffle>, seed: [u8; 32]) -> Result<()> {
        instructions::fair::handle_reveal_shuffle(ctx, seed)
    }

    pub fn close_shoe(ctx: Context<CloseShoe>) -> Result<()> {
        instructions::fair::handle_close_shoe(ctx)
    }

    pub fn reveal_and_settle<'info>(ctx: Context<'info, RevealAndSettle<'info>>, args: SettleArgs) -> Result<()> {
        instructions::settle::handle_reveal_and_settle(ctx, args)
    }

    pub fn record_quality(ctx: Context<RecordQuality>, good: u32, total: u32, ev_loss_cents: u64) -> Result<()> {
        instructions::quality::handle_record_quality(ctx, good, total, ev_loss_cents)
    }

    pub fn create_badge_collection(ctx: Context<CreateBadgeCollection>, name: String, uri: String) -> Result<()> {
        instructions::quality::handle_create_badge_collection(ctx, name, uri)
    }

    pub fn award_badge(ctx: Context<AwardBadge>, badge_id: u8, name: String, uri: String) -> Result<()> {
        instructions::quality::handle_award_badge(ctx, badge_id, name, uri)
    }
}
