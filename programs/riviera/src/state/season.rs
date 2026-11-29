use anchor_lang::prelude::*;

use crate::constants::LEADERBOARD_SIZE;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, PartialEq, Eq)]
pub struct BoardEntry {
    pub player: Pubkey,
    pub net_cents: i64,
    pub hands: u32,
}

#[account]
#[derive(InitSpace)]
pub struct SeasonBoard {
    pub season: u16,
    pub bump: u8,
    pub started_at: i64,
    pub entries: [BoardEntry; LEADERBOARD_SIZE],
    pub _reserved: [u8; 32],
}

impl SeasonBoard {
    pub fn upsert(&mut self, player: Pubkey, net_cents: i64, hands: u32) {
        let mut list: Vec<BoardEntry> = self
            .entries
            .iter()
            .copied()
            .filter(|e| e.player != Pubkey::default() && e.player != player)
            .collect();
        list.push(BoardEntry { player, net_cents, hands });
        list.sort_by(|a, b| b.net_cents.cmp(&a.net_cents).then(b.hands.cmp(&a.hands)));
        list.truncate(LEADERBOARD_SIZE);
        let mut out = [BoardEntry::default(); LEADERBOARD_SIZE];
        for (i, e) in list.into_iter().enumerate() {
            out[i] = e;
        }
        self.entries = out;
    }
}
