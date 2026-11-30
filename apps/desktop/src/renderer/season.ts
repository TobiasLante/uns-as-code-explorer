// 0.2.21 (owner 18.11.2026: "mache bisschen weihnachtsverzierung dran"): the season's decoration — from 15 November to 6 January
export function seasonal(d: Date = new Date()): boolean {
  const m = d.getMonth(), day = d.getDate();
  return (m === 10 && day >= 15) || m === 11 || (m === 0 && day <= 6);
}
