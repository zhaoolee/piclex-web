export const classicTVTitle = '经典电视剧台词';
export const classicTVDeckID = '3c2eaf10-f893-4de8-8e77-ee709cb1c800';
export const brokeGirlsDeckID = '3bb68f79-98ce-4932-982f-f76784fb359d';

export function tvShowLabel(id: string) {
 if (id === classicTVDeckID) return '老友记 Friends · 生活大爆炸';
 if (id === brokeGirlsDeckID) return '破产姐妹 · 2 Broke Girls';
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
