use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Profile {
    pub player: Pubkey,
    pub kind: u8,
    pub bump: u8,
    pub season: u16,
    pub hands_played: u64,
    pub hands_won: u64,
    pub net_cents: i64,
    pub season_net_cents: i64,
    pub season_hands: u32,
    pub good_decisions: u32,
    pub total_decisions: u32,
    pub ev_loss_cents: u64,
    pub quality_bps: u16,
    pub badges: u64,
    pub best_balance: u64,
    pub created_at: i64,
    pub updated_at: i64,
    pub _reserved: [u8; 64],
}

impl Profile {
    pub fn roll_season(&mut self, season: u16) {
        if self.season != season {
            self.season = season;
            self.season_net_cents = 0;
            self.season_hands = 0;
        }
    }

    pub fn record_hand(&mut self, delta: i64, now: i64) {
        self.hands_played = self.hands_played.saturating_add(1);
        self.season_hands = self.season_hands.saturating_add(1);
        if delta > 0 {
            self.hands_won = self.hands_won.saturating_add(1);
        }
        self.net_cents = self.net_cents.saturating_add(delta);
        self.season_net_cents = self.season_net_cents.saturating_add(delta);
        self.updated_at = now;
    }
}
