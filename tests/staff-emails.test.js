load("scheduling.js");
const date = (iso) => iso;
const visit = (scanEnd = "12:30", scanStart = "11:00") => ({ date: "2026-12-02", booking: "booked", confirmed: true, lab: { start: "09:00", end: "11:00" }, scan: { start: scanStart, end: scanEnd, wandingRequired: true } });
const full = { lab: { dryLab: "dan" }, scan: { lead: "dan", support: "jo" }, managers: ["dan"] };
const managing = { lab: { dryLab: "amy" }, scan: { lead: "jo", support: "kim" }, managers: ["dan"] };
const entry = (appointment, doc) => ({ v: visitStaffEntry(appointment, doc, 1) });
const body = (changes, email) => staffEmailContent("Dan", changes[email], date).lines[2];

let changes = staffChanges({}, entry(visit(), full), "2026-11-24", () => true);
check("assigned lists each role once, with times and the short scan folded in", body(changes, "dan"),
  "You've been staffed for the visit on **==2026-12-02 (9:00 AM – 1:00 PM)==**. **Your assignment:** Dry Lab (9:00-11:00), Scanner (11:00-12:30 ⚠️ [SHORT SCAN]), & Lab Manager (Whole Visit).");

changes = staffChanges(entry(visit(), full), entry(visit(), managing), "2026-11-24", () => true);
check("a changed role says the assignment changed, not the times", body(changes, "dan"),
  "Your assignment has changed for the visit on **==2026-12-02 (9:00 AM – 1:00 PM)==**. **Before:** Dry Lab, Scanner, & Lab Manager. **Now:** Lab Manager (Whole Visit).");
check("no short scan notice once someone is off the scan", /SHORT SCAN/.test(body(changes, "dan")), false);
check("swapping lead and second scanner emails nobody", changes.jo, undefined);

changes = staffChanges(entry(visit(), full), entry(visit("13:00", "11:30"), full), "2026-11-24", () => true);
check("same roles at new times says the times changed", body(changes, "dan").startsWith("Your times have changed"), true);
check("new times flag an unusual start", /Scanner \(11:30-1:00 🕒 \[SEE TIME\] ⚠️ \[SHORT SCAN\]\)/.test(body(changes, "dan")), true);

changes = staffChanges(entry(visit(), full), {}, "2026-11-24", () => false);
check("a cancelled visit", body(changes, "dan"), "The visit on **==2026-12-02 (9:00 AM – 1:00 PM)==** has been **cancelled**. You were: Dry Lab, Scanner, & Lab Manager.");
changes = staffChanges(entry(visit(), full), {}, "2026-11-24", () => true);
check("taken off a visit", body(changes, "dan"), "You're no longer staffed for the visit on **==2026-12-02 (9:00 AM – 1:00 PM)==**. You were: Dry Lab, Scanner, & Lab Manager.");

const custom = staffEmailContent("Dan", [{ ...changes.dan[0], custom: "Line one\nLine two" }], date).lines;
check("a lab manager's own wording replaces the paragraph", custom.slice(2, 4), ["Line one", "Line two"]);

const reminder = staffEmailContent("Dan", [{ type: "reminder", key: "v", visit: visitStaffEntry(visit(), full, 1), roles: visitStaffEntry(visit(), full, 1).people.dan }], date);
check("a re-sent email reminds them of their assignment", reminder.lines[2], "A reminder that you're staffed for the visit on **==2026-12-02 (9:00 AM – 1:00 PM)==**. **Your assignment:** Dry Lab (9:00-11:00), Scanner (11:00-12:30 ⚠️ [SHORT SCAN]), & Lab Manager (Whole Visit).");
check("with its own subject", reminder.subject, "Study Visit: reminder that you're staffed for 2026-12-02");

check("a short lab portion leaves a wrap-up", wrapUpPortion({ lab: { start: "09:30", end: "11:00" }, scan: { start: "11:00", end: "13:00" } }), { start: 13 * 60, end: 13 * 60 + 30 });
check("a usual visit has no separate wrap-up", wrapUpPortion({ lab: { start: "09:00", end: "11:00" }, scan: { start: "11:00", end: "13:00" } }), null);
check("nor does a scan-only visit", wrapUpPortion({ scan: { start: "11:00", end: "12:00" } }), null);

// 2026-12-08 is a Tuesday: the 2nd of December 2026. 2026-12-29 is the last Tuesday of the month.
const every = (repeat, extra = {}) => ({ from: "2026-12-08", repeat, ...extra });
check("every other week counts from the week it starts", ["2026-12-08", "2026-12-15", "2026-12-22", "2027-03-30"].map((iso) => repeatsOn(every("2weeks"), iso)), [true, false, true, true]);
check("every 3 weeks", ["2026-12-15", "2026-12-29"].map((iso) => repeatsOn(every("3weeks"), iso)), [false, true]);
check("monthly in the 2nd week", ["2026-12-08", "2026-12-15", "2027-01-12", "2027-01-05"].map((iso) => repeatsOn(every("monthly", { monthWeek: 2 }), iso)), [true, false, true, false]);
check("monthly in the last week", ["2026-12-29", "2026-12-22", "2027-01-26"].map((iso) => repeatsOn(every("monthly", { monthWeek: -1 }), iso)), [true, false, true]);
check("no repeat is every week", repeatsOn({ from: "2026-12-08" }, "2026-12-15"), true);

// The week of Wednesday 2026-12-16 runs Monday 2026-12-14 to Sunday 2026-12-20.
const weekDocs = [
  { date: "2026-12-14", visitKey: "a", lab: { dryLab: "ann", wetLab: "ann" }, managers: ["ann"] },
  { date: "2026-12-18", visitKey: "b", scan: { lead: "ann", support: "ben" } },
  { date: "2026-12-16", visitKey: "this", lab: { dryLab: "ann" } },
  { date: "2026-12-21", visitKey: "c", lab: { dryLab: "ann" } },
  { date: "2026-12-11", visitKey: "d", lab: { dryLab: "ben" } },
];
const weekCounts = staffingCounts(weekDocs, "2026-12-16", "this");
check("the week's total counts each other visit once, after the visit too", [countOf(weekCounts, "total", "ann"), countOf(weekCounts, "total", "ben")], [2, 1]);
check("and per kind for suggestions", [countOf(weekCounts, "lab", "ann"), countOf(weekCounts, "scan", "ann"), countOf(weekCounts, "managers", "ann")], [1, 1, 1]);
