// Staffing rules for participant visits. Nothing here touches the page, so the same rules run on the website,
// in tests, and in the Google Apps Script that copies staffing to Google Calendar (apps-script/Code.gs).

// Phlebotomy levels, most experienced first. Each person has at most one.
const PHLEBOTOMY_LEVELS = ["Experienced Phlebotomist", "Phlebotomist", "Training Phlebotomist"];
const PHLEBOTOMY_TAGS = ["Experienced", "Regular", "Training"];
const SKILLS = ["Wet Lab", "Dry Lab", ...PHLEBOTOMY_LEVELS, "Level 1 Scanning", "Level 2 Scanning", "Auxiliary Support Scanning"];
// Training saved under older names is read under the new ones. Phlebotomy from before there were levels counts as Phlebotomist.
const SKILL_RENAMES = {
  "Level 1 Scanner": "Level 1 Scanning",
  "Level 2 Scanner": "Level 2 Scanning",
  "Auxiliary Support Scanner": "Auxiliary Support Scanning",
  Phlebotomy: "Phlebotomist",
};
const SECONDARY_SKILLS = ["Wanding/Taping"];
// Responsibilities aren't staffing roles. Booking lets someone book participants into visits.
const RESPONSIBILITIES = ["Booking"];
// The emails reviewers can each turn on or off. Staff emails about visits they're staffing can't be turned off.
const REVIEWER_EMAILS = [
  { key: "requests", label: "Requests to review", help: "Time off requests and schedule changes from RAs, within about 10 minutes. Your own aren't emailed to you." },
  { key: "schedules", label: "Class schedules added", help: "Within about 10 minutes of an RA adding their class schedule." },
  { key: "updates", label: "Saved schedule changes", help: "Changes and time off that Grad Students/Post-Docs save without review." },
  { key: "bookings", label: "New bookings", help: "Within about 10 minutes of a booker sending the visit's Screener ID and any note on the booking form." },
  { key: "cancellations", label: "Cancellations", help: "Straight away when a booking is cancelled (the visit stays open to rebook), or a booked or staffed visit is cancelled. New bookings are their own email (see New bookings)." },
  { key: "scanReminders", label: "Scan booking reminder", help: "At 8:30 AM each morning, which newly opened visit needs its scan booked." },
  { key: "unbookedSlots", label: "Unbooked visits", help: "At 8:30 AM, any open participant slot 3 days away that still isn't booked." },
  { key: "missingSchedules", label: "Missing class schedules", help: "A week before a semester starts, which RAs still haven't added their class schedule." },
  { key: "websiteUpdates", label: "Website updates", help: "When the USC academic calendar or staff holidays need the next year's dates added, then monthly until they're in." },
  { key: "celebrations", label: "Birthdays and graduations", help: "At 8:30 AM, 1 month, 1 week and 1 day before, and on the day, with their favorite color, dessert and dietary restrictions/allergies." },
];
// What each person is in the lab directory. It's only a label: what someone can do on the site comes from their role.
const DIRECTORY_TITLES = ["RA", "PhD Student", "Post-Doc", "Lab Manager", "PI"];

// Birthdays are kept as "MM-DD", without the year. Ones saved before that ("YYYY-MM-DD") read the same way.
function birthdayMonthDay(birthday) {
  return String(birthday || "").slice(-5);
}

// Each person's role is also their place in the lab directory: RAs ("ra", or "member" from before), PhD Students and
// Post-Docs ("grad"), Lab Managers ("reviewer") and the PI ("pi"). A grad is a PhD Student unless saved as a Post-Doc.
// firestore.rules matches this.
const ROLE_FOR_TITLE = { RA: "ra", "PhD Student": "grad", "Post-Doc": "grad", "Lab Manager": "reviewer", PI: "pi" };

function titleOf(member) {
  if (member.role === "pi") return "PI";
  if (member.role === "reviewer") return "Lab Manager";
  if (member.role === "grad") return member.title === "Post-Doc" ? "Post-Doc" : "PhD Student";
  return "RA";
}

// The PI isn't a lab manager: they get none of the lab managers' emails or tools, unless they turn on Lab Management
// Mode themselves, for instance while there's no lab manager. Then the site treats them as one.
function actsAsLabManager(member) {
  return Boolean(member) && (member.role === "reviewer" || (member.role === "pi" && member.labManagement === true));
}

// Marks a calendar event that has a note for its staff, which is its first line.
const SEE_NOTE = "📝 [SEE NOTE]";

// Marks a visit whose times aren't the usual ones, wherever it's shown.
const SEE_TIME = "🕒 [SEE TIME]";

// Before there were separate settings, one switch covered every email, so it still applies to any not set yet. A PI
// only gets the ones they've turned on themselves, in Lab Management Mode.
function wantsEmail(member, kind) {
  if (member.role === "pi") return member.labManagement === true && Boolean(member.emails) && member.emails[kind] === true;
  if (member.emails && kind in member.emails) return member.emails[kind] !== false;
  return member.notify !== false;
}
const DEFAULT_SLOTS = {
  lab: { start: "09:00", end: "11:00" },
  scan: { start: "11:00", end: "13:00", wandingRequired: true },
};
const SLOT_TITLES = { lab: "Participant Visit - Lab", scan: "Participant Visit - Scan" };
const REGULAR_HOURS = { start: "08:00", end: "17:00" };
// A full visit lasts 4 hours from its start, even when the lab and scan portions take less. After the scan,
// a lab manager finishes up the visit; that wrap-up is at least the last 30 minutes.
const VISIT_MINUTES = 240;
const WRAP_UP_MINUTES = 30;
// Default visits open 60 days ahead, with the newest day added at 8:00 AM each morning.
const VISITS_DAYS_AHEAD = 60;
const VISITS_OPEN_HOUR = 8;
// Booking on the website starts with the visits from November 5, 2026. Earlier ones were booked the old way.
const BOOKING_STARTS = "2026-11-05";

// Emails the Apps Script sends to lab members other than reviewers. These only tell the site what to say when it asks
// who to email; the switches that actually send them are inviteStaff and emailLabMembers in apps-script/Code.gs, so
// keep the two in step.
const EMAIL_SWITCHES = { staff: true, labMembers: true };

// A lab portion can need all three lab roles (the usual), or just some of them for participants who only come in for
// part of it. `roles` on a lab portion lists the ones it needs; without it, it needs all three.
const LAB_ROLES = ["dryLab", "phlebotomy", "wetLab"];
const LAB_ONLY_KINDS = [
  { key: "drywet", label: "Dry & Wet Lab only", roles: ["dryLab", "wetLab"] },
  { key: "phlebwet", label: "Phlebotomy & Wet Lab only", roles: ["phlebotomy", "wetLab"] },
  { key: "wet", label: "Wet Lab only", roles: ["wetLab"] },
];

function labNeeds(slot) {
  const roles = slot && Array.isArray(slot.roles) ? slot.roles : LAB_ROLES;
  return { dryLab: roles.includes("dryLab"), phlebotomy: roles.includes("phlebotomy"), wetLab: roles.includes("wetLab") };
}

// When Wet Lab's 2 hours can start: within 30 minutes after phlebotomy ends, or of the lab portion's start when
// there's no phlebotomy. This is the time that counts as "phlebotomy" for that, in minutes.
function wetLabAnchor(slot, phlebotomyAt) {
  if (!labNeeds(slot).phlebotomy) return timeToMinutes(slot.start) - PHLEBOTOMY_MINUTES;
  return phlebotomyAt;
}

function isoWeekday(iso) {
  const [y, month, day] = iso.split("-").map(Number);
  return new Date(y, month - 1, day).getDay();
}

function staffHolidayOn(iso, holidays) {
  return holidays.find((holiday) => holiday.from <= iso && iso <= holiday.to) || null;
}

function isoOfDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function shiftIsoDays(iso, count) {
  const [y, month, day] = iso.split("-").map(Number);
  return isoOfDate(new Date(y, month - 1, day + count));
}

// The last date that has its default visit yet: 60 days from today from 8:00 AM, 59 before then.
function defaultVisitsThrough(now) {
  const ahead = VISITS_DAYS_AHEAD - (now.getHours() < VISITS_OPEN_HOUR ? 1 : 0);
  return isoOfDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + ahead));
}

// Every weekday that isn't a staff holiday gets a default visit, up to `through` when it's given.
// Saved records only hold changes to it, plus extra visits.
function appointmentsOn(iso, stored, holidays, through) {
  const list = [];
  const weekday = isoWeekday(iso);
  if (weekday !== 0 && weekday !== 6 && !staffHolidayOn(iso, holidays) && (!through || iso <= through)) {
    const override = stored.find((appointment) => appointment.defaultFor === iso);
    if (!override) {
      list.push({ id: null, defaultFor: iso, date: iso, lab: { ...DEFAULT_SLOTS.lab }, scan: { ...DEFAULT_SLOTS.scan } });
    } else if (!override.cancelled) {
      list.push(override);
    }
  }
  for (const appointment of stored) {
    if (!appointment.defaultFor && appointment.date === iso && !appointment.cancelled) list.push(appointment);
  }
  return list;
}

function cancelledDefaultOn(iso, stored) {
  return stored.find((appointment) => appointment.defaultFor === iso && appointment.cancelled) || null;
}

// Staffing and invites are stored under this key, which stays the same when a default visit is first changed.
function visitKey(appointment) {
  return appointment.id || `default-${appointment.defaultFor}`;
}

// In minutes: when the visit starts and ends, and when the wrap-up after the scan starts.
// A visit with only one part lasts as long as that part.
function visitWindow(appointment) {
  const parts = ["lab", "scan"].filter((kind) => appointment[kind]).map((kind) => appointment[kind]);
  const start = Math.min(...parts.map((part) => timeToMinutes(part.start)));
  const partsEnd = Math.max(...parts.map((part) => timeToMinutes(part.end)));
  const end = appointment.lab && appointment.scan ? Math.max(start + VISIT_MINUTES, partsEnd) : partsEnd;
  const afterScan = appointment.scan ? timeToMinutes(appointment.scan.end) : partsEnd;
  return { start, end, wrapUpStart: Math.max(start, Math.min(afterScan, end - WRAP_UP_MINUTES)) };
}

// The end of a full visit after both its parts are over, which its lab managers cover, in minutes: for instance when a
// late start or an early scan leaves the lab portion short of 2 hours. Null when the parts fill the visit, or it has
// only one part.
function wrapUpPortion(appointment) {
  if (!appointment.lab || !appointment.scan) return null;
  const { end } = visitWindow(appointment);
  const partsEnd = Math.max(timeToMinutes(appointment.lab.end), timeToMinutes(appointment.scan.end));
  return partsEnd < end ? { start: partsEnd, end } : null;
}

function lengthText(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts = [];
  if (hours) parts.push(`${hours} hour${hours === 1 ? "" : "s"}`);
  if (rest) parts.push(`${rest} minutes`);
  return parts.join(" ");
}

// Confirmed, staffed visits whose lab portion doesn't start at 9:00 AM, or whose scan doesn't start at 11:00 AM, get
// 🕒 [SEE TIME], so nobody turns up at the usual time by mistake. Pass "lab" or "scan" for just that portion's notes,
// or nothing for both; `staffed` says whether the visit has approved staffing. Other visits aren't flagged.
function unusualTimes(appointment, only, staffed) {
  if (visitStatus(appointment) !== "confirmed" || !staffed) return [];
  const notes = [];
  const usual = (time, usualTime, part) => {
    if (time !== usualTime) notes.push(`${part} starts at ${clockTime(timeToMinutes(time))} instead of ${clockTime(timeToMinutes(usualTime))}`);
  };
  if (only !== "scan" && appointment.lab) usual(appointment.lab.start, DEFAULT_SLOTS.lab.start, "Lab portion");
  if (only !== "lab" && appointment.scan) usual(appointment.scan.start, DEFAULT_SLOTS.scan.start, "Scan");
  return notes;
}

// A scan booked for less than the usual 2 hours (often 1.5) gets its own warning, wherever the scan is shown.
const SHORTENED_SCAN = "⚠️ [SHORT SCAN]";

function shortenedScan(appointment) {
  if (!appointment.scan) return "";
  const length = timeToMinutes(appointment.scan.end) - timeToMinutes(appointment.scan.start);
  return length < 120 ? `The scan is only ${lengthText(length)} long` : "";
}

// Where a visit is in booking: "open" (including a cancelled booking waiting to be rebooked), "booked" (waiting for
// a reviewer to confirm it) or "confirmed".
function visitStatus(appointment) {
  if (appointment.booking !== "booked") return "open";
  return appointment.confirmed ? "confirmed" : "booked";
}

function isBooked(appointment) {
  return visitStatus(appointment) !== "open";
}

// A visit's lab portion and scan from its start time and scan times: the lab portion runs 2 hours from the start,
// or until the scan if that's sooner. Times are "HH:MM".
function visitPartsFrom(start, scanStart, scanEnd, wandingRequired = true) {
  const from = timeToMinutes(start);
  const scanFrom = timeToMinutes(scanStart);
  const labEnd = scanFrom > from && scanFrom < from + 120 ? scanFrom : from + 120;
  return {
    lab: { start, end: clockOf(labEnd) },
    scan: { start: scanStart, end: scanEnd, wandingRequired },
  };
}

// The start times a booker can ask for instead of the slot's, which a reviewer has to approve.
const REQUESTABLE_STARTS = ["08:00", "08:15", "08:30", "08:45", "09:00", "09:15", "09:30", "09:45", "10:00"];

function visitPartsLabel(appointment) {
  if (appointment.lab && appointment.scan) return "";
  if (!appointment.lab) return "Scan only";
  const roles = appointment.lab.roles;
  const kind = Array.isArray(roles) && LAB_ONLY_KINDS.find((item) => item.roles.join("|") === LAB_ROLES.filter((role) => roles.includes(role)).join("|"));
  return kind ? kind.label : "Lab portion only";
}

function isOffHours(iso, start, end) {
  const weekday = isoWeekday(iso);
  return weekday === 0 || weekday === 6 || start < REGULAR_HOURS.start || end > REGULAR_HOURS.end;
}

function normalizeSkills(skills) {
  const renamed = [...new Set((skills || []).map((skill) => SKILL_RENAMES[skill] || skill))];
  // Only the highest phlebotomy level is kept.
  const level = PHLEBOTOMY_LEVELS.find((name) => renamed.includes(name));
  return renamed.filter((skill) => !PHLEBOTOMY_LEVELS.includes(skill) || skill === level);
}

// 0 for Experienced Phlebotomist, 1 for Phlebotomist, 2 for Training Phlebotomist, -1 for none.
function phlebotomyLevel(person) {
  return PHLEBOTOMY_LEVELS.findIndex((level) => person.skills.includes(level));
}

function withSkill(people, skill) {
  return people.filter((person) => person.skills.includes(skill));
}

const PHLEBOTOMY_MINUTES = 30;
const WET_LAB_MINUTES = 120;
const MAX_GAP_MINUTES = 30;
const TIMING_STEP_MINUTES = 5;

function clockTime(minutes) {
  const hour = Math.floor(minutes / 60);
  return `${hour % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hour < 12 || hour === 24 ? "AM" : "PM"}`;
}

// People without an isFree check (as in simple tests) count as free all day.
function freeBetween(person, from, to) {
  return person.isFree ? person.isFree(from, to) : true;
}

// The stretches of [from, to] someone is free, as [start, end] in minutes.
function freeIntervals(person, from, to) {
  const stretches = [];
  let runStart = null;
  for (let minute = from; minute < to; minute += TIMING_STEP_MINUTES) {
    const free = freeBetween(person, minute, minute + TIMING_STEP_MINUTES);
    if (free && runStart === null) runStart = minute;
    if (!free && runStart !== null) {
      stretches.push([runStart, minute]);
      runStart = null;
    }
  }
  if (runStart !== null) stretches.push([runStart, to]);
  return stretches;
}

// The same, as text such as "9:30 AM–10:30 AM".
function freeStretches(person, from, to) {
  return freeIntervals(person, from, to).map(([start, end]) => `${clockTime(start)}–${clockTime(end)}`);
}

// Wet Lab takes 2 hours and has to start no more than 30 minutes after phlebotomy ends. It may run past the slot.
function wetLabStarts(person, phlebotomyAt) {
  const starts = [];
  const earliest = phlebotomyAt + PHLEBOTOMY_MINUTES;
  for (let start = earliest; start <= earliest + MAX_GAP_MINUTES; start += TIMING_STEP_MINUTES) {
    if (freeBetween(person, start, start + WET_LAB_MINUTES)) starts.push(start);
  }
  return starts;
}

// Dry Lab needs someone for the whole slot. Phlebotomy needs 30 minutes at any point in the slot. Wet Lab follows
// phlebotomy as above, and must be a different person from Dry Lab. A slot is "tight" when no one can staff it with
// phlebotomy at the start and Wet Lab straight after, so it only works with a particular timing.
// Phlebotomy goes to the most experienced level that works: without an Experienced Phlebotomist the slot gets a
// warning, and with only a Training Phlebotomist it can't be staffed unless mobile phlebotomy is booked.
// A lab portion that only needs some roles (see LAB_ONLY_KINDS) is only checked for those.
function evaluateLab(people, slot = DEFAULT_SLOTS.lab) {
  const needs = labNeeds(slot);
  const slotStart = timeToMinutes(slot.start);
  const slotEnd = timeToMinutes(slot.end);
  const dry = needs.dryLab ? withSkill(people, "Dry Lab").filter((person) => freeBetween(person, slotStart, slotEnd)) : [];
  const phlebotomists = needs.phlebotomy ? people.filter((person) => phlebotomyLevel(person) >= 0)
    .sort((a, b) => phlebotomyLevel(a) - phlebotomyLevel(b)) : [];
  const wetLabbers = withSkill(people, "Wet Lab");

  // Each possible phlebotomy time; without phlebotomy, Wet Lab just starts from the beginning of the slot.
  const anchors = [];
  if (needs.phlebotomy) {
    for (let at = slotStart; at + PHLEBOTOMY_MINUTES <= slotEnd; at += TIMING_STEP_MINUTES) anchors.push(at);
  } else {
    anchors.push(wetLabAnchor(slot));
  }
  const options = anchors.map((at) => ({
    at,
    phlebotomy: phlebotomists.filter((person) => freeBetween(person, at, at + PHLEBOTOMY_MINUTES)),
    wet: wetLabbers.flatMap((person) => wetLabStarts(person, at).map((start) => ({ person, start }))),
  }));
  const phlebotomy = phlebotomists.filter((person) => options.some((option) => option.phlebotomy.includes(person)));
  const wet = wetLabbers.filter((person) => options.some((option) => option.wet.some((choice) => choice.person === person)));

  const plans = [];
  for (const option of options) {
    if (needs.phlebotomy && !option.phlebotomy.length) continue;
    // Whoever can start Wet Lab soonest, so a usual-time plan is found if anyone can make one.
    const choice = option.wet.filter((candidate) => !needs.dryLab || dry.some((dryPerson) => dryPerson !== candidate.person))
      .sort((a, b) => a.start - b.start)[0];
    if (choice) plans.push({ phlebotomyAt: option.at, wetStart: choice.start, level: needs.phlebotomy ? phlebotomyLevel(option.phlebotomy[0]) : 0 });
  }

  const problems = [];
  const flags = [];
  if (!wet.length) problems.push("No one available for Wet Lab");
  if (needs.dryLab && !dry.length) problems.push("No one available for Dry Lab");
  if (needs.phlebotomy && !phlebotomy.length) problems.push("No one available for Phlebotomy");
  if (!problems.length && !plans.length) {
    const timingWorks = options.some((option) => (!needs.phlebotomy || option.phlebotomy.length) && option.wet.length);
    problems.push(timingWorks
      ? `Wet Lab and Dry Lab need two different people, but only ${wet[0].name} is available for them`
      : "Phlebotomy and Wet Lab can't be lined up: Wet Lab needs 2 hours, starting within 30 minutes after phlebotomy ends");
  }

  const warnings = [];
  const level = needs.phlebotomy ? Math.min(...(plans.length ? plans.map((plan) => plan.level) : phlebotomy.map(phlebotomyLevel))) : 0;
  if (level === 2) {
    problems.push("Only a Training Phlebotomist is available: this visit can only be staffed if mobile phlebotomy is booked in advance");
  } else if (level === 1) {
    warnings.push("No Experienced Phlebotomist is available: mobile phlebotomy may need to be on stand-by, and if the participant has difficult veins, book mobile phlebotomy in advance");
    flags.push("No experienced phlebotomist");
  }

  // Tight timing is only flagged when no one can staff the visit at the usual times: phlebotomy at the start and Wet
  // Lab straight after. If anyone qualified can, it isn't flagged, even if the most experienced phlebotomist can't.
  const usual = anchors[0];
  const isStandard = (plan) => plan.phlebotomyAt === usual && plan.wetStart === usual + PHLEBOTOMY_MINUTES;
  const levelPlans = plans.filter((plan) => plan.level === level);
  const standard = levelPlans.find(isStandard) || plans.find(isStandard);
  const tight = !problems.length && !standard;
  const plan = problems.length ? null : standard || levelPlans[0];

  // Anyone who can only help at certain times is marked, with the details listed under the names.
  const notes = [];
  const markPhlebotomy = phlebotomy.map((person) => {
    const tagged = { ...person, tag: PHLEBOTOMY_TAGS[phlebotomyLevel(person)] };
    if (freeBetween(person, slotStart, slotEnd)) return tagged;
    notes.push(`${person.name} (Phlebotomy): free ${freeStretches(person, slotStart, slotEnd).join(", ")}`);
    return { ...tagged, limited: true };
  });
  const markWet = wet.map((person) => {
    if (wetLabStarts(person, usual).includes(usual + PHLEBOTOMY_MINUTES)) return person;
    const starts = [...new Set(options.flatMap((option) => option.wet.filter((choice) => choice.person === person).map((choice) => choice.start)))].sort((a, b) => a - b);
    const range = starts[0] === starts[starts.length - 1] ? `at ${clockTime(starts[0])}` : `between ${clockTime(starts[0])} and ${clockTime(starts[starts.length - 1])}`;
    notes.push(`${person.name} (Wet Lab): can only start ${range}`);
    return { ...person, limited: true };
  });

  const wetRange = plan ? `${clockTime(plan.wetStart)}–${clockTime(plan.wetStart + WET_LAB_MINUTES)}` : "";
  return {
    groups: [
      { label: "Wet Lab", people: markWet },
      ...(needs.dryLab ? [{ label: "Dry Lab", people: dry }] : []),
      ...(needs.phlebotomy ? [{ label: "Phlebotomy", people: markPhlebotomy }] : []),
    ],
    problems,
    warnings,
    flags,
    tight,
    timing: plan && tight
      ? (needs.phlebotomy ? `Works if phlebotomy is at ${clockTime(plan.phlebotomyAt)} and Wet Lab runs ${wetRange}` : `Works if Wet Lab runs ${wetRange}`)
      : "",
    notes,
  };
}

// For showing a result: "problem", "tight" (amber: tight timing or a warning) or "ready", and names with an asterisk
// when someone is only free part of the time, plus their phlebotomy level.
function staffingState(result) {
  if (result.problems.length) return "problem";
  return result.tight || (result.warnings || []).length ? "tight" : "ready";
}

function personLabel(person) {
  return `${person.name}${person.limited ? "*" : ""}${person.tag ? ` (${person.tag})` : ""}`;
}

// Two scanners are needed. Auxiliary support only counts alongside someone with Level 2 Scanning,
// and outside regular hours one of the two must have Level 2 Scanning.
function evaluateScan(people, { offHours, wandingRequired }) {
  const level2 = withSkill(people, "Level 2 Scanning");
  const level1 = withSkill(people, "Level 1 Scanning").filter((person) => !level2.includes(person));
  const auxiliary = withSkill(people, "Auxiliary Support Scanning")
    .filter((person) => !level2.includes(person) && !level1.includes(person));
  const scannerCount = level2.length + level1.length + auxiliary.length;
  const problems = [];

  if (offHours) {
    if (!level2.length) {
      problems.push("Outside regular hours (weekdays 8 AM–5 PM) someone with Level 2 Scanning is required, and no one is available");
    } else if (scannerCount < 2) {
      problems.push("Needs 2 scanners, but only 1 is available");
    }
  } else {
    const staffed = level1.length + level2.length >= 2 || (level2.length >= 1 && auxiliary.length >= 1);
    if (!staffed && scannerCount < 2) {
      problems.push(`Needs 2 scanners, but ${scannerCount ? "only 1 is" : "none are"} available`);
    } else if (!staffed) {
      problems.push("Auxiliary Support Scanning must be paired with someone with Level 2 Scanning, and no one is available");
    }
  }
  const wanding = withSkill(people, "Wanding/Taping");
  if (wandingRequired && !wanding.length) problems.push("No one available for wanding/taping");

  return {
    groups: [
      { label: "Lead Scanners Available", people: offHours ? level2 : [...level2, ...level1] },
      { label: "Support Scanners Available", people: offHours ? [...level1, ...auxiliary] : auxiliary },
      { label: "Wanding/Taping Available", people: wanding },
    ],
    problems,
    warnings: [],
    flags: [],
  };
}

// --- Who is free for a visit ---
// `data` is { members, availability, timeOff, semesters, events }: everyone's saved entries plus the USC academic calendar.

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function timeToMinutes(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function academicDayOff(iso, events) {
  return events.some((event) => event.from <= iso && iso <= event.to && (event.kind === "holiday" || event.kind === "break"));
}

// Classes only meet between the first and last day of a semester, and not on holidays or recesses.
function classesMeetOn(iso, semesters, events) {
  if (!semesters.length) return true;
  const inSemester = semesters.some((semester) => semester.classesBegin <= iso && iso <= semester.classesEnd);
  return inSemester && !academicDayOff(iso, events);
}

// How often a standing conflict repeats: every week (no `repeat`), every 2–4 weeks counted from the week it starts,
// or monthly in one week of the month (`monthWeek` 1–4, or -1 for the last), such as the 2nd Tuesday.
const REPEAT_WEEKS = { "2weeks": 2, "3weeks": 3, "4weeks": 4 };

function repeatsOn(block, iso) {
  const [y, month, day] = iso.split("-").map(Number);
  if (block.repeat === "monthly") {
    return block.monthWeek === -1 ? day + 7 > new Date(y, month, 0).getDate() : Math.ceil(day / 7) === block.monthWeek;
  }
  const every = REPEAT_WEEKS[block.repeat];
  if (!every) return true;
  const mondayOf = (date) => {
    const [yy, mm, dd] = date.split("-").map(Number);
    return Date.UTC(yy, mm - 1, dd) - ((isoWeekday(date) + 6) % 7) * 86400000;
  };
  return Math.round((mondayOf(iso) - mondayOf(block.from)) / (7 * 86400000)) % every === 0;
}

function blockOverlaps(block, email, iso, startMinutes, endMinutes, data) {
  return block.ownerEmail === email && block.from <= iso && (!block.to || iso <= block.to) && block.days.includes(WEEKDAY_NAMES[isoWeekday(iso)]) &&
    !(block.skipDates || []).includes(iso) && repeatsOn(block, iso) && (block.type !== "class" || classesMeetOn(iso, data.semesters, data.events)) &&
    timeToMinutes(block.start) < endMinutes && startMinutes < timeToMinutes(block.end);
}

// Time off waiting for review still counts, so nobody is scheduled on a day they've asked to be away.
function timeOffOverlaps(request, email, iso, startMinutes, endMinutes) {
  return request.ownerEmail === email && request.status !== "declined" && request.from <= iso && iso <= request.to &&
    (!request.start || (timeToMinutes(request.start) < endMinutes && startMinutes < timeToMinutes(request.end)));
}

function isBusyDuring(email, iso, startMinutes, endMinutes, data) {
  return data.availability.some((block) => blockOverlaps(block, email, iso, startMinutes, endMinutes, data))
    || data.timeOff.some((request) => timeOffOverlaps(request, email, iso, startMinutes, endMinutes));
}

// What keeps someone from being free during [start, end] on a date, as short descriptions with their times.
function conflictsDuring(email, iso, startMinutes, endMinutes, data) {
  const range = (start, end) => `${clockTime(timeToMinutes(start))}–${clockTime(timeToMinutes(end))}`;
  const conflicts = data.availability.filter((block) => blockOverlaps(block, email, iso, startMinutes, endMinutes, data))
    .map((block) => `${block.type === "class" ? "Class" : `Conflict${block.note ? ` (${block.note})` : ""}`}, ${range(block.start, block.end)}`);
  for (const request of data.timeOff.filter((item) => timeOffOverlaps(item, email, iso, startMinutes, endMinutes))) {
    conflicts.push(`Time off${request.status === "pending" ? " (waiting for review)" : ""}, ${request.start ? range(request.start, request.end) : "all day"}${request.note ? ` (${request.note})` : ""}`);
  }
  return conflicts;
}

function peopleAvailable(iso, start, end, data) {
  return data.members
    .filter((member) => (member.skills || []).length)
    .filter((member) => !isBusyDuring(member.email, iso, timeToMinutes(start), timeToMinutes(end), data))
    .map((member) => ({ name: member.name, email: member.email, skills: member.skills }));
}

// People with their free time on a date, checked as it's needed. By default only people with training.
function candidatesOn(iso, data, include = (member) => (member.skills || []).length) {
  return data.members.filter(include).map((member) => ({
    name: member.name,
    email: member.email,
    skills: member.skills || [],
    role: member.role,
    labManagement: member.labManagement === true,
    isFree: (from, to) => !isBusyDuring(member.email, iso, from, to, data),
  }));
}

function evaluateVisitSlot(iso, slot, kind, data) {
  if (kind === "lab") {
    // Lab roles don't all need the whole slot, so each person's free time is checked as the timing is worked out.
    return evaluateLab(candidatesOn(iso, data), slot);
  }
  const people = peopleAvailable(iso, slot.start, slot.end, data);
  return evaluateScan(people, { offHours: isOffHours(iso, slot.start, slot.end), wandingRequired: slot.wandingRequired !== false });
}

// --- Lab managers ---
// Reviewers are the lab managers. Ideally they cover the whole visit between them (handing off is fine);
// at the very least one must be there for the wrap-up after the scan.

function managerCandidates(iso, data) {
  return candidatesOn(iso, data, actsAsLabManager);
}

// The stretches of [from, to] when none of these people are free.
function uncoveredStretches(people, from, to) {
  const gaps = [];
  let gapStart = null;
  for (let minute = from; minute < to; minute += TIMING_STEP_MINUTES) {
    const covered = people.some((person) => freeBetween(person, minute, Math.min(minute + TIMING_STEP_MINUTES, to)));
    if (!covered && gapStart === null) gapStart = minute;
    if (covered && gapStart !== null) {
      gaps.push([gapStart, minute]);
      gapStart = null;
    }
  }
  if (gapStart !== null) gaps.push([gapStart, to]);
  return gaps;
}

function stretchText(stretches) {
  return stretches.map(([from, to]) => `${clockTime(from)}–${clockTime(to)}`).join(", ");
}

function evaluateManagers(managers, { start, end, wrapUpStart }) {
  const notes = [];
  const present = managers.filter((manager) => freeStretches(manager, start, end).length);
  const people = present.map((manager) => {
    if (freeBetween(manager, start, end)) return manager;
    notes.push(`${manager.name} (Lab manager): free ${freeStretches(manager, start, end).join(", ")}`);
    return { ...manager, limited: true };
  });
  const problems = [];
  const warnings = [];
  const flags = [];
  const wrapUpGaps = uncoveredStretches(present, wrapUpStart, end);
  const gaps = uncoveredStretches(present, start, end);
  if (!present.length) {
    problems.push("No lab manager is free during this visit");
  } else if (wrapUpGaps.length) {
    problems.push(`No lab manager is free for the wrap-up at the end of the visit (${clockTime(wrapUpStart)}–${clockTime(end)})`);
  } else if (gaps.length) {
    warnings.push(`Lab managers can't cover the whole visit (no one is free ${stretchText(gaps)}), though someone is free for the wrap-up at the end`);
    flags.push("Lab manager gaps");
  }
  return { group: { label: "Lab Manager", people }, problems, warnings, flags, notes };
}

// One part of a visit, plus the lab manager check for the visit as a whole.
function evaluateVisitPart(iso, appointment, kind, data) {
  const part = evaluateVisitSlot(iso, appointment[kind], kind, data);
  const managers = evaluateManagers(managerCandidates(iso, data), visitWindow(appointment));
  return {
    ...part,
    groups: [...part.groups, managers.group],
    problems: [...part.problems, ...managers.problems],
    warnings: [...(part.warnings || []), ...managers.warnings],
    flags: [...(part.flags || []), ...managers.flags],
    notes: [...(part.notes || []), ...managers.notes],
  };
}

// --- Suggested staffing ---
// Assignments are saved per visit as { date, visitKey, lab: { dryLab, phlebotomy, phlebotomyAt, wetLab, wetLabStart },
// scan: { lead, support, wanding }, managers: [emails] }, with emails for people and "HH:MM" for times.

function clockOf(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

function staffedEmails(assignment) {
  const lab = assignment.lab || {};
  const scan = assignment.scan || {};
  return [lab.dryLab, lab.phlebotomy, lab.wetLab, scan.lead, scan.support, scan.wanding, ...(assignment.managers || [])].filter(Boolean);
}

// How many visits each person is staffed on in a visit's week (Monday to Sunday, before or after it), other than that
// visit, so suggestions spread the week's work fairly. Each kind of role has its own count, and a visit counts once
// per kind: Dry Lab and Wet Lab share "lab", phlebotomy is its own, and any scan role (lead, second scanner or
// wanding/taping, or more than one of those) counts once as "scan". Lab managers have "managers", and "total" counts
// each visit once whatever someone does on it.
const COUNT_KINDS = ["lab", "phlebotomy", "scan", "managers", "total"];

function weekOf(iso) {
  const monday = shiftIsoDays(iso, -((isoWeekday(iso) + 6) % 7));
  return { from: monday, to: shiftIsoDays(monday, 6) };
}

function staffingCounts(staffing, iso, exceptKey) {
  const { from, to } = weekOf(iso);
  const counts = Object.fromEntries(COUNT_KINDS.map((kind) => [kind, new Map()]));
  const add = (kind, emails) => {
    for (const email of new Set(emails.filter(Boolean))) counts[kind].set(email, (counts[kind].get(email) || 0) + 1);
  };
  for (const doc of staffing) {
    if (doc.visitKey === exceptKey || doc.date < from || doc.date > to) continue;
    add("total", staffedEmails(doc));
    const lab = doc.lab || {};
    const scan = doc.scan || {};
    add("lab", [lab.dryLab, lab.wetLab]);
    add("phlebotomy", lab.mobilePhlebotomy ? [] : [lab.phlebotomy]);
    add("scan", [scan.lead, scan.support, scan.wanding]);
    add("managers", doc.managers || []);
  }
  return counts;
}

function countOf(counts, kind, email) {
  return (counts[kind] && counts[kind].get(email)) || 0;
}

// RAs only staff scans as a last resort: lab managers, post-docs and grad students come first.
function isRaRole(person) {
  return !person.role || person.role === "member" || person.role === "ra";
}

// The earliest timing that works for this phlebotomist and Wet Lab person, so phlebotomy at the start and Wet Lab
// straight after whenever they can. With no phlebotomist (none needed, or mobile phlebotomy booked), only Wet Lab's
// own time is checked.
function labTiming(slot, phlebotomist, wetLabber) {
  const slotStart = timeToMinutes(slot.start);
  const slotEnd = timeToMinutes(slot.end);
  if (!labNeeds(slot).phlebotomy) {
    const anchor = wetLabAnchor(slot);
    const [wetStart] = wetLabStarts(wetLabber, anchor);
    return wetStart === undefined ? null : { phlebotomyAt: anchor, wetStart, standard: wetStart === slotStart };
  }
  for (let at = slotStart; at + PHLEBOTOMY_MINUTES <= slotEnd; at += TIMING_STEP_MINUTES) {
    if (phlebotomist && !freeBetween(phlebotomist, at, at + PHLEBOTOMY_MINUTES)) continue;
    const [wetStart] = wetLabStarts(wetLabber, at);
    if (wetStart !== undefined) return { phlebotomyAt: at, wetStart, standard: at === slotStart && wetStart === slotStart + PHLEBOTOMY_MINUTES };
  }
  return null;
}

// Ranked by phlebotomy level, then by who has done the fewest of these roles lately, then by the usual timing.
// `counts` comes from staffingCounts.
function labOptions(iso, slot, data, counts, limit = 3) {
  const needs = labNeeds(slot);
  const people = candidatesOn(iso, data);
  // A role the lab portion doesn't need is left empty (null) in every option.
  const dry = needs.dryLab ? withSkill(people, "Dry Lab").filter((person) => freeBetween(person, timeToMinutes(slot.start), timeToMinutes(slot.end))) : [null];
  const phlebotomists = needs.phlebotomy ? people.filter((person) => phlebotomyLevel(person) >= 0) : [null];
  const wetLabbers = withSkill(people, "Wet Lab");
  const timings = new Map();
  const timingFor = (phlebotomist, wetLabber) => {
    const key = `${phlebotomist ? phlebotomist.email : ""}|${wetLabber.email}`;
    if (!timings.has(key)) timings.set(key, labTiming(slot, phlebotomist, wetLabber));
    return timings.get(key);
  };
  const options = [];
  for (const dryPerson of dry) {
    for (const phlebotomist of phlebotomists) {
      for (const wetLabber of wetLabbers) {
        if (wetLabber === dryPerson) continue;
        const timing = timingFor(phlebotomist, wetLabber);
        if (!timing) continue;
        const staff = [dryPerson, phlebotomist, wetLabber].filter(Boolean);
        options.push({
          dryLab: dryPerson ? dryPerson.email : null,
          phlebotomy: phlebotomist ? phlebotomist.email : null,
          phlebotomyAt: needs.phlebotomy ? clockOf(timing.phlebotomyAt) : null,
          wetLab: wetLabber.email,
          wetLabStart: clockOf(timing.wetStart),
          level: phlebotomist ? phlebotomyLevel(phlebotomist) : 0,
          standard: timing.standard,
          load: [dryPerson, wetLabber].filter(Boolean).reduce((sum, person) => sum + countOf(counts, "lab", person.email), 0)
            + (phlebotomist ? countOf(counts, "phlebotomy", phlebotomist.email) : 0),
          names: staff.map((person) => person.name).join(" "),
        });
      }
    }
  }
  options.sort((a, b) => a.level - b.level || a.load - b.load || Number(b.standard) - Number(a.standard) || a.names.localeCompare(b.names));
  return options.slice(0, limit);
}

function canLeadScan(person, offHours) {
  return person.skills.includes("Level 2 Scanning") || (!offHours && person.skills.includes("Level 1 Scanning"));
}

function isScanner(person) {
  return ["Level 1 Scanning", "Level 2 Scanning", "Auxiliary Support Scanning"].some((skill) => person.skills.includes(skill));
}

// Auxiliary Support Scanning only counts alongside someone with Level 2 Scanning.
function canSupportScan(support, lead) {
  if (!isScanner(support)) return false;
  const fullScanner = support.skills.includes("Level 1 Scanning") || support.skills.includes("Level 2 Scanning");
  return fullScanner || lead.skills.includes("Level 2 Scanning");
}

// A scanner who can also do wanding/taping is preferred for it, so the scan needs fewer people. Options with fewer
// RAs come first, then those whose people have scanned least lately.
function scanOptions(iso, slot, data, counts, limit = 3) {
  const people = candidatesOn(iso, data).filter((person) => freeBetween(person, timeToMinutes(slot.start), timeToMinutes(slot.end)));
  const offHours = isOffHours(iso, slot.start, slot.end);
  const scans = (person) => countOf(counts, "scan", person.email);
  const wanders = withSkill(people, "Wanding/Taping").sort((a, b) => Number(isRaRole(a)) - Number(isRaRole(b)) || scans(a) - scans(b) || a.name.localeCompare(b.name));
  const options = [];
  for (const lead of people.filter((person) => canLeadScan(person, offHours))) {
    for (const support of people) {
      if (support === lead || !canSupportScan(support, lead)) continue;
      let wanding = null;
      if (slot.wandingRequired !== false) {
        wanding = [lead, support].find((person) => person.skills.includes("Wanding/Taping")) || wanders.find((person) => person !== lead && person !== support);
        if (!wanding) continue;
      }
      const staff = [...new Set([lead, support, ...(wanding ? [wanding] : [])])];
      options.push({
        lead: lead.email,
        support: support.email,
        wanding: wanding ? wanding.email : null,
        ras: staff.filter(isRaRole).length,
        load: staff.reduce((sum, person) => sum + scans(person), 0),
        leadLevel2: lead.skills.includes("Level 2 Scanning"),
        pair: [lead.email, support.email].sort().join("|"),
        names: `${lead.name} ${support.name}`,
      });
    }
  }
  options.sort((a, b) => a.ras - b.ras || a.load - b.load || Number(b.leadLevel2) - Number(a.leadLevel2) || a.names.localeCompare(b.names));
  const seen = new Set();
  return options.filter((option) => !seen.has(option.pair) && seen.add(option.pair)).slice(0, limit);
}

// One lab manager for the whole visit if possible, then two who hand off, then just someone for the wrap-up.
function managerOptions(iso, appointment, data, counts, limit = 3) {
  const managers = managerCandidates(iso, data);
  const window = visitWindow(appointment);
  const covers = (group, from) => !uncoveredStretches(group, from, window.end).length;
  const byLoad = (a, b) => a.load - b.load || a.names.localeCompare(b.names);
  const option = (group, coverage) => ({ managers: group.map((manager) => manager.email), coverage, load: group.reduce((sum, manager) => sum + countOf(counts, "managers", manager.email), 0), names: group.map((manager) => manager.name).join(" ") });
  let options = managers.filter((manager) => covers([manager], window.start)).map((manager) => option([manager], "whole"));
  if (!options.length) {
    for (const [index, first] of managers.entries()) {
      for (const second of managers.slice(index + 1)) {
        if (covers([first, second], window.start)) options.push(option([first, second], "whole"));
      }
    }
  }
  if (!options.length) options = managers.filter((manager) => covers([manager], window.wrapUpStart)).map((manager) => option([manager], "wrap-up"));
  return options.sort(byLoad).slice(0, limit);
}

// Checks a saved or proposed assignment against everyone's current schedules. Issues are things that don't work;
// warnings can go ahead with care.
function checkAssignment(iso, appointment, assignment, data) {
  const people = new Map(candidatesOn(iso, data, () => true).map((person) => [person.email, person]));
  const issues = [];
  const warnings = [];
  const needs = (email, role, cleared, from, to) => {
    if (!email) {
      issues.push(`No one is assigned to ${role}`);
      return null;
    }
    const person = people.get(email);
    if (!person) {
      issues.push(`${email} (${role}) is no longer on the lab list`);
      return null;
    }
    if (!cleared(person)) issues.push(`${person.name} isn't cleared for ${role}`);
    if (!freeBetween(person, from, to)) issues.push(`${person.name} isn't free for ${role} (${clockTime(from)}–${clockTime(to)})`);
    return person;
  };
  const has = (skill) => (person) => person.skills.includes(skill);

  if (appointment.lab) {
    const lab = assignment.lab || {};
    const required = labNeeds(appointment.lab);
    const slotStart = timeToMinutes(appointment.lab.start);
    const slotEnd = timeToMinutes(appointment.lab.end);
    const at = required.phlebotomy ? (lab.phlebotomyAt ? timeToMinutes(lab.phlebotomyAt) : slotStart) : wetLabAnchor(appointment.lab);
    const wetStart = lab.wetLabStart ? timeToMinutes(lab.wetLabStart) : at + PHLEBOTOMY_MINUTES;
    if (required.dryLab) needs(lab.dryLab, "Dry Lab", has("Dry Lab"), slotStart, slotEnd);
    // With mobile phlebotomy booked, no one from the lab does phlebotomy.
    const phlebotomist = required.phlebotomy && !lab.mobilePhlebotomy
      ? needs(lab.phlebotomy, "Phlebotomy", (person) => phlebotomyLevel(person) >= 0, at, at + PHLEBOTOMY_MINUTES)
      : null;
    needs(lab.wetLab, "Wet Lab", has("Wet Lab"), wetStart, wetStart + WET_LAB_MINUTES);
    if (required.phlebotomy && (at < slotStart || at + PHLEBOTOMY_MINUTES > slotEnd)) issues.push("Phlebotomy has to be during the lab portion");
    if (wetStart < at + PHLEBOTOMY_MINUTES || wetStart > at + PHLEBOTOMY_MINUTES + MAX_GAP_MINUTES) {
      issues.push(required.phlebotomy ? "Wet Lab has to start within 30 minutes after phlebotomy ends" : "Wet Lab has to start within 30 minutes of the start of the lab portion");
    }
    if (lab.dryLab && lab.dryLab === lab.wetLab) issues.push("Wet Lab and Dry Lab must be different people");
    if (phlebotomist && phlebotomyLevel(phlebotomist) === 2) {
      issues.push(`${phlebotomist.name} is a Training Phlebotomist: this visit can only go ahead if mobile phlebotomy is booked in advance`);
    } else if (phlebotomist && phlebotomyLevel(phlebotomist) === 1) {
      warnings.push(`${phlebotomist.name} isn't an Experienced Phlebotomist: mobile phlebotomy may need to be on stand-by, and if the participant has difficult veins, book mobile phlebotomy in advance`);
    }
  }

  if (appointment.scan) {
    const scan = assignment.scan || {};
    const from = timeToMinutes(appointment.scan.start);
    const to = timeToMinutes(appointment.scan.end);
    const offHours = isOffHours(iso, appointment.scan.start, appointment.scan.end);
    const lead = needs(scan.lead, "Lead scanner", (person) => canLeadScan(person, offHours), from, to);
    const support = needs(scan.support, "Support scanner", isScanner, from, to);
    if (scan.lead && scan.lead === scan.support) issues.push("The two scanners must be different people");
    if (lead && support && lead !== support && !canSupportScan(support, lead)) {
      issues.push("Auxiliary Support Scanning must be paired with someone with Level 2 Scanning");
    }
    if (offHours && lead && !lead.skills.includes("Level 2 Scanning")) {
      issues.push("Outside regular hours (weekdays 8 AM–5 PM) the lead scanner needs Level 2 Scanning");
    }
    if (appointment.scan.wandingRequired !== false) needs(scan.wanding, "Wanding/Taping", has("Wanding/Taping"), from, to);
  }

  const window = visitWindow(appointment);
  const managers = (assignment.managers || []).map((email) => people.get(email)).filter(Boolean);
  if (!managers.length) {
    issues.push("No lab manager is assigned");
  } else if (uncoveredStretches(managers, window.wrapUpStart, window.end).length) {
    issues.push(`The assigned lab manager${managers.length === 1 ? " isn't" : "s aren't"} free for the wrap-up at the end of the visit (${clockTime(window.wrapUpStart)}–${clockTime(window.end)})`);
  } else if (uncoveredStretches(managers, window.start, window.end).length) {
    warnings.push(`The assigned lab manager${managers.length === 1 ? " isn't" : "s aren't"} free ${stretchText(uncoveredStretches(managers, window.start, window.end))}`);
  }
  return { issues, warnings };
}

// The email a booker sends the reviewers from their own USC account when they book a visit, with a blank Screener ID
// line for them to fill in. `when` is the visit's day and times, `parts` its lab and scan times, `requestedStart`
// any other start time they asked for, and `link` the visit on the site. The site drafts it; the Apps Script sends a
// sample in its test emails.
function bookingEmail({ when, parts, requestedStart, link, note, from }) {
  const steps = [
    `1. Confirm the booking on the Lab Calendar and record the scan time${requestedStart ? ", approving or changing the requested start time" : ""}: `,
    "2. Staff it from the suggested staffing. Approving the staffing sends the staff their calendar invites and emails automatically.",
    "3. Add the appointment to the lab's appointment calendar in Google Calendar, with the participant ID and other study details. Participant information goes there only, never on the lab's Researcher Portal website.",
  ];
  const details = [
    ...(from ? [`Booked by: ${from}`] : []),
    parts,
    ...(requestedStart ? [`Requested start time: ${requestedStart} (needs your approval)`] : []),
    ...(note ? [`Note: ${note}`] : []),
  ];
  // The same email with the visit's date and time in bold and the Screener ID line bold and highlighted, for
  // pasting into Gmail, which can't take formatting from a link.
  const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const html = [
    "A participant is booked for this visit.",
    "",
    `Visit: <b>${escape(when)}</b>`,
    ...details.map(escape),
    "",
    '<span style="background-color:#ffff00"><b>Screener ID:</b></span>&nbsp;',
    "",
    "For reviewers:",
    `${escape(steps[0])}<a href="${escape(link)}">${escape(link)}</a>`,
    ...steps.slice(1).map(escape),
  ].map((line) => `<div>${line || "<br>"}</div>`).join("");
  return {
    subject: `Booked: ${when}${requestedStart ? " (start time change requested)" : ""}`,
    body: [
      "A participant is booked for this visit.",
      "",
      `Visit: ${when}`,
      ...details,
      "",
      "Screener ID: ",
      "",
      "For reviewers:",
      `${steps[0]}${link}`,
      ...steps.slice(1),
    ].join("\n"),
    html,
  };
}

// Each assigned person's roles on a visit, as [{ email, role, from, to }] with times in minutes.
function staffRoles(appointment, assignment) {
  const roles = [];
  // `part` is the portion the role belongs to; lab managers cover the whole visit.
  const add = (email, role, from, to, part) => {
    if (email) roles.push({ email, role, from, to, part });
  };
  if (appointment.lab && assignment.lab) {
    const lab = assignment.lab;
    add(lab.dryLab, "Dry Lab", timeToMinutes(appointment.lab.start), timeToMinutes(appointment.lab.end), "lab");
    const at = timeToMinutes(lab.phlebotomyAt || appointment.lab.start);
    if (!lab.mobilePhlebotomy) add(lab.phlebotomy, "Phlebotomy", at, at + PHLEBOTOMY_MINUTES, "lab");
    const wetStart = timeToMinutes(lab.wetLabStart || appointment.lab.start);
    add(lab.wetLab, "Wet Lab", wetStart, wetStart + WET_LAB_MINUTES, "lab");
  }
  if (appointment.scan && assignment.scan) {
    const from = timeToMinutes(appointment.scan.start);
    const to = timeToMinutes(appointment.scan.end);
    add(assignment.scan.lead, "Lead scanner", from, to, "scan");
    add(assignment.scan.support, "Support scanner", from, to, "scan");
    add(assignment.scan.wanding, "Wanding/Taping", from, to, "scan");
  }
  const window = visitWindow(appointment);
  for (const email of assignment.managers || []) add(email, "Lab manager", window.start, window.end, "visit");
  return roles;
}

// Who does what and when, as lines for the site and the calendar invites. `nameOf` turns an email into a name.
function assignmentLines(appointment, assignment, nameOf) {
  const range = (from, to) => `${clockTime(from)}–${clockTime(to)}`;
  const lines = { lab: [], scan: [], managers: [] };
  if (appointment.lab && assignment.lab) {
    const lab = assignment.lab;
    if (lab.dryLab) lines.lab.push(`Dry Lab: ${nameOf(lab.dryLab)}, ${range(timeToMinutes(appointment.lab.start), timeToMinutes(appointment.lab.end))}`);
    if (lab.mobilePhlebotomy || lab.phlebotomy) {
      const at = timeToMinutes(lab.phlebotomyAt || appointment.lab.start);
      lines.lab.push(`Phlebotomy: ${lab.mobilePhlebotomy ? "Mobile phlebotomy (booked)" : nameOf(lab.phlebotomy)}, ${range(at, at + PHLEBOTOMY_MINUTES)}`);
    }
    if (lab.wetLab) {
      const start = timeToMinutes(lab.wetLabStart || appointment.lab.start);
      lines.lab.push(`Wet Lab: ${nameOf(lab.wetLab)}, ${range(start, start + WET_LAB_MINUTES)}`);
    }
  }
  if (appointment.scan && assignment.scan) {
    const scan = assignment.scan;
    const times = range(timeToMinutes(appointment.scan.start), timeToMinutes(appointment.scan.end));
    if (scan.lead) lines.scan.push(`Lead scanner: ${nameOf(scan.lead)}, ${times}`);
    if (scan.support) lines.scan.push(`Support scanner: ${nameOf(scan.support)}, ${times}`);
    if (scan.wanding) lines.scan.push(`Wanding/Taping: ${nameOf(scan.wanding)}, ${times}`);
  }
  if ((assignment.managers || []).length) {
    const window = visitWindow(appointment);
    lines.managers.push(`Lab manager: ${assignment.managers.map(nameOf).join(" and ")}, ${range(window.start, window.end)}, including the wrap-up at the end (${range(window.wrapUpStart, window.end)})`);
  }
  return lines;
}

// --- Staff emails ---
// Shared by the Apps Script, which sends them, and the site, which shows a lab manager each email before it goes out
// so they can change it.

// What one person is told about one visit: the visit's times, how many visits are that day, each person's roles as
// "Role, 9:00 AM–11:00 AM", and which portions have unusual times or a shortened scan.
function visitStaffEntry(appointment, assignment, participants = 1) {
  const window = visitWindow(appointment);
  const people = {};
  for (const role of staffRoles(appointment, assignment)) {
    (people[role.email] = people[role.email] || []).push(`${role.role}, ${clockTime(role.from)}–${clockTime(role.to)}`);
  }
  return {
    date: appointment.date,
    visit: `${clockTime(window.start)} – ${clockTime(window.end)}`,
    participants,
    people,
    unusual: {
      lab: unusualTimes(appointment, "lab", true).length > 0,
      scan: unusualTimes(appointment, "scan", true).length > 0,
      visit: unusualTimes(appointment, undefined, true).length > 0,
    },
    short: Boolean(shortenedScan(appointment)),
  };
}

// A person's roles on a visit as people read them: the lead, support and wanding/taping roles are all "Scanner",
// listed once, and phlebotomy is "Phleb". Each has its times, or "Whole Visit" for a lab manager, and the scan is
// marked ⚠️ [SHORT SCAN] when it's shortened. 🕒 [SEE TIME] marks a portion with unusual times.
const STAFF_ROLE_NAMES = {
  "Dry Lab": ["Dry Lab", "lab"], Phlebotomy: ["Phleb", "lab"], "Mobile phlebotomy": ["Phleb", "lab"], "Wet Lab": ["Wet Lab", "lab"],
  "Lead scanner": ["Scanner", "scan"], "Support scanner": ["Scanner", "scan"], "Wanding/Taping": ["Scanner", "scan"],
  "Lab manager": ["Lab Manager", "visit"],
};

function dutiesOf(roleTexts, visit = {}) {
  const duties = [];
  for (const text of roleTexts || []) {
    const match = /^(.*), (.*?)–(.*)$/.exec(text);
    const [name, part] = STAFF_ROLE_NAMES[match ? match[1] : text] || [match ? match[1] : text, ""];
    const from = match ? match[2] : "";
    const to = match ? match[3] : "";
    const same = duties.find((duty) => duty.name === name);
    if (same) continue;
    duties.push({ name, part, from, to });
  }
  const unusual = visit.unusual || {};
  return duties.map((duty) => {
    const flags = [...(unusual[duty.part] ? [SEE_TIME] : []), ...(duty.part === "scan" && visit.short ? [SHORTENED_SCAN] : [])];
    const short = (time) => time.replace(/ [AP]M$/, "");
    const when = duty.part === "visit" ? "Whole Visit" : `${short(duty.from)}-${short(duty.to)}`;
    return { name: duty.name, plain: `${duty.name} (${when})`, full: `${duty.name} (${[when, ...flags].join(" ")})` };
  });
}

// "A", "A & B", "A, B, & C".
function andList(items) {
  if (items.length <= 2) return items.join(" & ");
  return `${items.slice(0, -1).join(", ")}, & ${items[items.length - 1]}`;
}

// The changes for each person between what they were last told and now, keyed by email. `stillScheduled(key, date)`
// tells a visit that's been unstaffed from one that's been cancelled. A change people wouldn't notice, such as
// swapping lead and second scanner, isn't counted.
function staffChanges(before, after, todayIso, stillScheduled) {
  const changes = {};
  const add = (email, change) => (changes[email] = changes[email] || []).push(change);
  const read = (roles) => dutiesOf(roles).map((duty) => duty.plain).join("|");
  for (const [key, visit] of Object.entries(after)) {
    const old = before[key];
    for (const [email, roles] of Object.entries(visit.people)) {
      const was = old && old.people[email];
      if (!was) add(email, { type: "assigned", key, visit, roles });
      else if (read(was) !== read(roles) || old.date !== visit.date) add(email, { type: "changed", key, visit, roles, was, oldVisit: old });
    }
    for (const [email, roles] of Object.entries((old && old.people) || {})) {
      if (!visit.people[email]) add(email, { type: "removed", key, visit: old, roles });
    }
  }
  for (const [key, old] of Object.entries(before)) {
    // Visits that have happened are simply forgotten.
    if (after[key] || old.date < todayIso) continue;
    const type = stillScheduled(key, old.date) ? "removed" : "cancelled";
    for (const [email, roles] of Object.entries(old.people)) add(email, { type, key, visit: old, roles });
  }
  return changes;
}

// One visit's part of a staff email, as a single paragraph. `dateText` turns "2026-12-02" into "Wed, Dec 2, 2026".
// **…** is bold and ==…== highlighted, as the visit's date and times are in every email.
function staffChangeText(change, dateText) {
  const mark = (text) => `**==${text}==**`;
  const when = (visit) => `${mark(`${dateText(visit.date)} (${visit.visit})`)}${visit.participants > 1 ? `, one of ${visit.participants} visits that day` : ""}`;
  const now = dutiesOf(change.roles, change.visit);
  if (change.type === "assigned") {
    return `You've been staffed for the visit on ${when(change.visit)}. **Your assignment:** ${andList(now.map((duty) => duty.full))}.`;
  }
  if (change.type === "reminder") {
    return `A reminder that you're staffed for the visit on ${when(change.visit)}. **Your assignment:** ${andList(now.map((duty) => duty.full))}.`;
  }
  if (change.type === "removed") {
    return `You're no longer staffed for the visit on ${when(change.visit)}. You were: ${andList(now.map((duty) => duty.name))}.`;
  }
  if (change.type === "cancelled") {
    return `The visit on ${when(change.visit)} has been **cancelled**. You were: ${andList(now.map((duty) => duty.name))}.`;
  }
  const was = dutiesOf(change.was, change.oldVisit);
  if (change.oldVisit.date !== change.visit.date) {
    return `Your visit has moved from ${mark(dateText(change.oldVisit.date))} to ${when(change.visit)}. **Your assignment:** ${andList(now.map((duty) => duty.full))}.`;
  }
  const sameRoles = was.map((duty) => duty.name).join("|") === now.map((duty) => duty.name).join("|");
  return sameRoles
    ? `Your times have changed for the visit on ${when(change.visit)}. **Before:** ${andList(was.map((duty) => duty.plain))}. **Now:** ${andList(now.map((duty) => duty.full))}.`
    : `Your assignment has changed for the visit on ${when(change.visit)}. **Before:** ${andList(was.map((duty) => duty.name))}. **Now:** ${andList(now.map((duty) => duty.full))}.`;
}

const STAFF_SUBJECTS = {
  assigned: (date) => `Study Visit: you're staffed for ${date}`,
  reminder: (date) => `Study Visit: reminder that you're staffed for ${date}`,
  changed: (date) => `Study Visit: your assignment changed for ${date}`,
  removed: (date) => `Study Visit: you're no longer staffed for ${date}`,
  cancelled: (date) => `Study Visit: cancelled for ${date}`,
};

// The whole email for one person, as { subject, lines }. A change can carry `message` (added by the lab manager) or
// `custom` (the lab manager's own wording for that visit, used in place of the usual paragraph).
function staffEmailContent(name, changes, dateText) {
  const lines = [`Hi ${name},`, ""];
  for (const change of changes) {
    lines.push(...(change.custom ? change.custom.split("\n") : [staffChangeText(change, dateText)]));
    if (change.message && !change.custom) lines.push(`**Message from ${change.messageBy}:** ${change.message}`);
    lines.push("");
  }
  lines.push("Your Google Calendar has been updated to match. Questions? Ask the lab manager.");
  const first = changes[0];
  const subject = changes.length === 1 ? STAFF_SUBJECTS[first.type](dateText(first.visit.date)) : `Study Visits: ${changes.length} updates for you`;
  return { subject, lines };
}
