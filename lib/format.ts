const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** 2026-12-06 -> "6 Dec 2026" */
export const prettyDate = (iso: string): string => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** For letters and tool messages, which stay plain ASCII. */
export const rupees = (n: number): string => `Rs ${n.toLocaleString("en-IN")}`;
/** For the screen. */
export const inr = (n: number): string => `₹${n.toLocaleString("en-IN")}`;
/** Today's calendar date in India (UTC+5:30), as yyyy-mm-dd. */
export const todayInIndia = (): string => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
