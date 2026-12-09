export const classicTVTitle = '经典电视剧台词';
import {bigBangDeckID,brokeGirlsDeckID,friendsDeckID} from '../../../packages/practice/src/classic-tv.mjs';

export function tvShowLabel(id: string) {
 if (id === bigBangDeckID) return '生活大爆炸 · The Big Bang Theory';
 if (id === brokeGirlsDeckID) return '破产姐妹 · 2 Broke Girls';
 if (id === friendsDeckID) return '老友记 · Friends';
}

export function splitTVDecks<T extends {id: string}>(decks: T[]) {
 const start = decks.findIndex(deck => tvShowLabel(deck.id));
 if (start === -1) return {before: decks, tv: [], after: []};
 const rest = decks.slice(start);
 return {
  before: decks.slice(0, start),
  tv: rest.filter(deck => tvShowLabel(deck.id)),
  after: rest.filter(deck => !tvShowLabel(deck.id)),
 };
}
