const ACADEMIC_PATH = "data/academic-calendar.json";
const STAFF_HOLIDAYS_PATH = "data/staff-holidays.json";
const SNAP_MINUTES = 15;
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const WEEK_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEK_HEADERS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
// Kept clear of the teal accent so a person's color never looks like a site control.
const COLORS = ["#4f46e5", "#c2410c", "#be123c", "#7c3aed", "#a16207", "#0369a1", "#4d7c0f", "#9d174d"];
const OCR_PAGE_LIMIT = 5;

const LIBRARIES = {
  pdf: {
    src: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
    integrity: "sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e",
  },
  ocr: {
    src: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js",
    integrity: "sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F",
  },
};
const PDF_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

const messagesEl = document.getElementById("messages");
const filtersEl = document.getElementById("filters");
const calendarEl = document.getElementById("calendar");
const weekLabelEl = document.getElementById("week-label");
const miniGridEl = document.getElementById("mini-grid");
const miniLabelEl = document.getElementById("mini-label");
const rowsEl = document.getElementById("rows");
const conflictRowsEl = document.getElementById("conflict-rows");
const FREQUENCIES = [["", "Every week"], ["2weeks", "Every other week"], ["3weeks", "Every 3 weeks"], ["4weeks", "Every 4 weeks"], ["monthly", "Once a month"]];
const MONTH_WEEKS = [[1, "1st"], [2, "2nd"], [3, "3rd"], [4, "4th"], [-1, "Last"]];
// How often the standing conflicts on Update Your Availability repeat, shown under their days and times.
const conflictFrequency = frequencyPicker();
document.getElementById("conflict-frequency").append(...conflictFrequency.nodes);
const uploadStatusEl = document.getElementById("upload-status");
const reviewEl = document.getElementById("review");
const saveButton = document.getElementById("save");
const semesterEl = document.getElementById("semester");
const classFromEl = document.getElementById("term-from");
const classToEl = document.getElementById("term-to");
const dialogEl = document.getElementById("event-dialog");

// Team Availability shows only the people selected here (by email), and starts with no one selected.
let teamShown = new Set();
let selected = startOfDay(new Date());
let miniYear = selected.getFullYear();
let miniMonth = selected.getMonth();
let members = [];
let blocks = [];
let semesters = [];
let events = [];
let academicError = "";
let activeTab = "class";
let activePage = "calendar";
let me = null;
let availability = [];
let timeOff = [];
let editing = null;
let actingFor = null;
let shownMembers = new Set();
let memberPickerOpen = false;
let changeRequests = [];
let appointments = [];
let staffHolidays = [];
// The week calendar's view: "appointments" (the Lab Calendar), "mine" (your own times, under Update your
// Availability), and for reviewers under Administrative Schedules "unavailability", "availability", "staffing" and
// "checker".
let calendarView = "appointments";
let adminView = "team";
// Lab managers' staffing information on the Lab Calendar: off until it's turned on, and whose schedule is shown.
let staffingOverlay = false;
let overlayPerson = "";
let teamView = "unavailability";
let staffing = [];
// The Staffing calendar's days whose slots have been changed from the usual ones.
let referenceDays = [];
let reviewerContacts = [];
let bookingFilter = "open";
let myProfile = null;
let directory = [];
let profiles = [];
let privatePhones = [];
// [{ email, semesters }]: who has said they have no classes in which semesters.
let noClasses = [];
// The USC calendars as lab managers last saved them, with who saved them, when they have.
let calendarSettings = { academic: null, holidays: null };
// True until someone has filled in their profile the first time they sign in.
let onboarding = false;
let directoryTab = "all";
// Lab managers switch the directory between the Lab Directory and Birthdays, Grad Dates, and More.
let directoryView = "directory";
let directorySort = { key: "name", dir: 1 };
let detailsSort = { key: "name", dir: 1 };
// The roles ticked on the Availability calendar's filter, by leaf key.
let availabilityRoles = new Set();
let reviewFilter = "pending";
let shownHealthWarning = false;
let prefs = null;
// How many requests are waiting, straight from the database as they come in; null until it's first heard.
let livePending = null;
let stopWatchingPending = null;
let pendingRefreshTimer = null;
let weekLayout = { firstHour: 8, lastHour: 18 };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showMessage(text) {
  messagesEl.append(el("div", "message", text));
}

// Lab managers are told at the top of the page when the Apps Script's 10-minute checks have stopped or are failing,
// since emails and calendar updates wait on them.
function warnIfScriptStopped(health) {
  if (!isReviewer() || !health || !health.frequentChecks || shownHealthWarning) return;
  const last = Date.parse(health.frequentChecks);
  const stopped = Date.now() - last > 60 * 60 * 1000;
  if (!stopped && !health.frequentChecksErrors) return;
  shownHealthWarning = true;
  showMessage(stopped
    ? `The automatic checks haven't run since ${new Date(last).toLocaleString()}, so emails and Google Calendar updates are waiting. In the Apps Script, check Executions and Triggers, or run setUp.`
    : `The last automatic check had a problem: ${health.frequentChecksErrors}`);
}

// Messages show on whichever page the person is using.
function setStatus(text, isError) {
  const status = activePage === "manage" ? document.getElementById("manage-status") : uploadStatusEl;
  status.textContent = text;
  status.classList.toggle("error", Boolean(isError));
}

function toIso(y, month, day) {
  return `${y}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, count) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
}

function startOfWeek(date) {
  return addDays(date, -date.getDay());
}

function sameDay(a, b) {
  return a.getTime() === b.getTime();
}

function dateToIso(date) {
  return toIso(date.getFullYear(), date.getMonth(), date.getDate());
}

function shiftIso(iso, count) {
  const [y, month, day] = iso.split("-").map(Number);
  return dateToIso(new Date(y, month - 1, day + count));
}

function formatIso(iso) {
  const [y, month, day] = iso.split("-").map(Number);
  return `${MONTH_NAMES[month - 1].slice(0, 3)} ${day}, ${y}`;
}

function formatIsoWithDay(iso) {
  const [y, month, day] = iso.split("-").map(Number);
  return `${WEEK_NAMES[new Date(y, month - 1, day).getDay()]}, ${formatIso(iso)}`;
}

function toMinutes(time) {
  const [hour, minute] = time.split(":").map(Number);
  return hour * 60 + minute;
}

function validTime(time) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}

function formatTime(time) {
  const [hour, minute] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function eventsOn(iso) {
  return events.filter((event) => event.from <= iso && iso <= event.to);
}

function isDayOff(iso) {
  return academicDayOff(iso, events);
}

// Days shown in red. The Lab, Staffing and availability calendars go by USC staff holidays, so class holidays and
// breaks (such as Veterans Day) aren't marked; the other views go by the academic calendar.
function shownAsDayOff(iso) {
  return isLabView() || isAvailabilityView() || isAppointmentsView() ? Boolean(staffHolidayOn(iso, staffHolidays)) : isDayOff(iso);
}

function classesMeet(iso) {
  return classesMeetOn(iso, semesters, events);
}

function blocksOn(date) {
  const iso = dateToIso(date);
  const dayName = DAYS[(date.getDay() + 6) % 7];
  return blocks.filter((block) =>
    block.type !== "ooo" && showsBlock(block) && block.from <= iso && (!block.to || iso <= block.to) &&
    block.days.includes(dayName) && !(block.skipDates || []).includes(iso) && repeatsOn(block, iso) && (block.type !== "class" || classesMeet(iso)));
}

function outOfOfficeOn(iso) {
  return blocks.filter((block) =>
    block.type === "ooo" && !block.start && showsBlock(block) && block.from <= iso && iso <= block.to);
}

function partDayTimeOffOn(iso) {
  return blocks.filter((block) =>
    block.type === "ooo" && block.start && showsBlock(block) && block.from <= iso && iso <= block.to);
}

// Lab managers, and the PI while they're in Lab Management Mode (see actsAsLabManager).
function isReviewer() {
  return actsAsLabManager(me);
}

// PhD Students, Post-Docs and the PI only see their own schedule, like RAs, but their changes and time off save
// without review.
function isGrad() {
  return Boolean(me) && (me.role === "grad" || me.role === "pi");
}

function isPi() {
  return Boolean(me) && me.role === "pi";
}

// Reviewers can always book. Anyone else needs the Booking responsibility.
function isBooker() {
  return Boolean(me) && (isReviewer() || normalizeSkills(me.skills).includes("Booking"));
}

function changesNeedReview() {
  return !isReviewer() && !isGrad();
}

// Everyone's own time off is reviewed except a Grad Student/Post-Doc's (reviewers can approve their own).
function ownTimeOffNeedsReview() {
  return !isGrad();
}

// Reviewers can enter times for any lab member; everyone else always works on their own.
function targetEmail() {
  return isReviewer() && actingFor ? actingFor : me.email;
}

function enteringForOther() {
  return targetEmail() !== me.email;
}

function canEditEntriesOf(email) {
  return email === me.email || isReviewer();
}

// Team Availability: a chip for everyone, always in view, to pick who's shown. The position and training filters,
// folded away underneath, select groups of people at once.
function renderFilters() {
  filtersEl.replaceChildren(...members.map((member) => {
    const chip = el("button", "chip");
    chip.type = "button";
    chip.style.setProperty("--member", member.color);
    chip.setAttribute("aria-pressed", String(teamShown.has(member.email)));
    chip.append(el("span", "dot"), member.name);
    chip.addEventListener("click", () => {
      if (teamShown.has(member.email)) teamShown.delete(member.email);
      else teamShown.add(member.email);
      renderFilters();
      renderWeek();
    });
    return chip;
  }));
  document.getElementById("team-people").hidden = !isTeamView();
  document.getElementById("team-filters").hidden = !isTeamView();
  if (isTeamView()) {
    renderRoleFilters();
    const shown = members.filter((member) => teamShown.has(member.email)).length;
    document.getElementById("team-people-count").textContent = shown ? `Showing ${shown} of ${members.length}` : "No one selected yet: pick people to see their times";
  }
  document.getElementById("empty").hidden = !isMineView() || blocks.some((block) => block.ownerEmail === targetEmail());
}

// Overlapping blocks in a day share the column width, side by side.
function layoutDay(dayBlocks) {
  const sorted = [...dayBlocks].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const placed = [];
  let cluster = [];
  let clusterEnd = "";

  function closeCluster() {
    const laneEnds = [];
    for (const block of cluster) {
      let lane = laneEnds.findIndex((end) => end <= block.start);
      if (lane === -1) lane = laneEnds.length;
      laneEnds[lane] = block.end;
      placed.push({ block, lane });
    }
    for (const item of placed.slice(-cluster.length)) item.laneCount = laneEnds.length;
    cluster = [];
  }

  for (const block of sorted) {
    if (cluster.length && block.start >= clusterEnd) {
      closeCluster();
      clusterEnd = "";
    }
    cluster.push(block);
    if (block.end > clusterEnd) clusterEnd = block.end;
  }
  if (cluster.length) closeCluster();
  return placed;
}

function formatHour(hour) {
  return `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`;
}

function formatWeekLabel(first, last) {
  const short = (date) => `${MONTH_NAMES[date.getMonth()].slice(0, 3)} ${date.getDate()}`;
  if (first.getFullYear() !== last.getFullYear()) {
    return `${short(first)}, ${first.getFullYear()} – ${short(last)}, ${last.getFullYear()}`;
  }
  if (first.getMonth() !== last.getMonth()) return `${short(first)} – ${short(last)}, ${last.getFullYear()}`;
  return `${MONTH_NAMES[first.getMonth()]} ${first.getDate()} – ${last.getDate()}, ${last.getFullYear()}`;
}

function positionFor(minutes) {
  return `calc(${(minutes - weekLayout.firstHour * 60) / 60} * var(--hour-height))`;
}

function heightFor(start, end) {
  return `calc(${(toMinutes(end) - toMinutes(start)) / 60} * var(--hour-height) - 2px)`;
}

function placeBlock(node, start, end, lane, laneCount) {
  node.style.top = positionFor(toMinutes(start));
  node.style.height = heightFor(start, end);
  node.style.left = `${(lane / laneCount) * 100}%`;
  node.style.width = `${100 / laneCount}%`;
}

// The Staffing view (it was Lab Events): who's available for each part of each visit.
function isLabView() {
  return calendarView === "staffing" && isReviewer();
}

function isAppointmentsView() {
  return calendarView === "appointments";
}

function isMineView() {
  return calendarView === "mine";
}

// My availability's calendar only shows the person whose times are being entered; Unavailability shows everyone not turned off.
function showsBlock(block) {
  if (isMineView()) return block.ownerEmail === targetEmail();
  return teamShown.has(block.ownerEmail);
}

// Unavailable Times and Available Times share their filters.
function isTeamView() {
  return isReviewer() && ["unavailability", "availability"].includes(calendarView);
}

function isAvailabilityView() {
  return calendarView === "availability" && isReviewer();
}

function isCheckerView() {
  return calendarView === "checker" && isReviewer();
}

function renderWeek() {
  const colorOf = new Map(members.map((member) => [member.name, member.color]));
  const today = startOfDay(new Date());
  const weekDates = Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(selected), index));
  weekLabelEl.textContent = formatWeekLabel(weekDates[0], weekDates[6]);
  const labView = isLabView();
  const availabilityView = isAvailabilityView();
  const appointmentsView = isAppointmentsView();

  // The hours stay the same from week to week, so the grid doesn't jump around while navigating.
  const timed = availabilityView ? [] : labView || appointmentsView
    ? [DEFAULT_SLOTS.lab, DEFAULT_SLOTS.scan, ...appointments.flatMap((appointment) => [appointment.lab, appointment.scan]).filter(Boolean)]
    : blocks.filter((block) => block.type !== "ooo" || block.start);
  const firstHour = Math.min(8, ...timed.map((block) => Math.floor(toMinutes(block.start) / 60)));
  const lastHour = Math.max(18, ...timed.map((block) => Math.ceil(toMinutes(block.end) / 60)));
  weekLayout = { firstHour, lastHour };
  calendarEl.style.setProperty("--hour-count", lastHour - firstHour);
  calendarEl.classList.toggle("lab-view", labView);
  calendarEl.classList.toggle("availability-view", availabilityView);
  calendarEl.classList.toggle("appointments-view", appointmentsView);

  const headers = weekDates.map((date) => {
    const header = el("div", `day-header${sameDay(date, today) ? " today" : ""}`);
    header.append(el("div", "muted", WEEK_NAMES[date.getDay()]), el("div", "day-number", String(date.getDate())));
    return header;
  });

  const allDayCells = weekDates.map((date) => {
    const iso = dateToIso(date);
    if (labView) return labAllDay(iso);
    if (appointmentsView) return withPersonAllDay(availabilityAllDay(iso), iso);
    return availabilityView ? availabilityAllDay(iso) : unavailabilityAllDay(iso, colorOf);
  });

  const hours = el("div", "hours");
  for (let hour = firstHour; hour < lastHour; hour++) {
    const label = el("div", "hour-label", formatHour(hour));
    label.style.top = positionFor(hour * 60);
    hours.append(label);
  }

  const columns = weekDates.map((date) => {
    const iso = dateToIso(date);
    const offDay = shownAsDayOff(iso);
    const column = el("div", `day${sameDay(date, today) ? " today" : ""}${offDay ? " day-off" : ""}`);
    if (labView) renderLabColumn(column, iso);
    else if (appointmentsView) renderAppointmentsColumn(column, iso);
    else if (availabilityView) renderAvailabilityColumn(column, iso, colorOf);
    else renderUnavailabilityColumn(column, date, colorOf);
    // Dragging across empty time adds a slot to check (Staffing), a visit (reviewers) or an unavailable time.
    if (labView) enableCreate(column, iso, openNewReferenceDialog);
    else if (appointmentsView && isReviewer()) enableCreate(column, iso, openNewVisitDialog);
    else if (!availabilityView && !appointmentsView) enableCreate(column, iso, openNewConflictDialog);
    return column;
  });

  calendarEl.replaceChildren(el("div", "corner"), ...headers, el("div", "all-day-gutter"), ...allDayCells, hours, ...columns);
}

// --- The Availability calendar (reviewers only) ---
// The opposite of Unavailability: each block is a time someone has nothing on their schedule. The filter has two
// parts, each with groups inside groups: positions in the lab, and training (the same groups as the Availability
// Checker).

const POSITION_LABELS = { RA: "RAs", "PhD Student": "PhD Students", "Post-Doc": "Post-Docs", "Lab Manager": "Lab Managers", PI: "PI" };
const AVAILABILITY_FILTERS = [
  { key: "position", label: "Position", section: "position", children: DIRECTORY_TITLES.map((title) => (
    { key: `title:${title}`, label: POSITION_LABELS[title] || title, matches: (person) => titleOf(person) === title }
  )) },
  { key: "phlebotomy", label: "Phlebotomists", section: "training", children: PHLEBOTOMY_LEVELS.map((level) => ({ key: level, label: level })) },
  { key: "Wet Lab", label: "Wet Lab", section: "training" },
  { key: "Dry Lab", label: "Dry Lab", section: "training" },
  { key: "scanning", label: "Scanners", section: "training", children: [
    { key: "Level 2 Scanning", label: "Level 2" },
    { key: "Level 1 Scanning", label: "Level 1" },
    { key: "Auxiliary Support Scanning", label: "Auxiliary Support" },
    { key: "Wanding/Taping", label: "Wanding/Taping" },
  ] },
  { key: "Booking", label: "Booking", section: "training" },
];

function filterLeaves(node) {
  return node.children ? node.children.flatMap(filterLeaves) : [node];
}

function leafMatches(leaf, person) {
  return leaf.matches ? leaf.matches(person) : (person.skills || []).includes(leaf.key);
}

// Nothing ticked shows everyone. Within positions, or within training, anyone matching any ticked box is shown;
// ticking both narrows it to people in both, such as RAs who are phlebotomists.
function matchesRoleFilter(person) {
  return ["position", "training"].every((section) => {
    const ticked = AVAILABILITY_FILTERS.filter((group) => group.section === section).flatMap(filterLeaves)
      .filter((leaf) => availabilityRoles.has(leaf.key));
    return !ticked.length || ticked.some((leaf) => leafMatches(leaf, person));
  });
}

// A group's box is ticked when everything in it is, and half-ticked when some of it is.
function filterBox(node, depth) {
  const leaves = filterLeaves(node);
  const picked = leaves.filter((leaf) => availabilityRoles.has(leaf.key)).length;
  const label = el("label", `role-option${node.children ? " role-group-label" : ""}`);
  const box = el("input");
  box.type = "checkbox";
  box.checked = picked === leaves.length;
  box.indeterminate = picked > 0 && picked < leaves.length;
  box.addEventListener("change", () => {
    const pickAll = picked < leaves.length;
    for (const leaf of leaves) {
      if (pickAll) availabilityRoles.add(leaf.key);
      else availabilityRoles.delete(leaf.key);
    }
    selectByRoleFilter();
  });
  const count = members.filter((member) => leaves.some((leaf) => leafMatches(leaf, member))).length;
  label.append(box, el("span", "", node.label), el("span", "role-count", String(count)));
  const item = el("div", depth === 0 ? "role-group" : "role-item");
  item.append(label);
  if (node.children) {
    const list = el("div", "role-tree");
    for (const child of node.children) list.append(filterBox(child, depth + 1));
    item.append(list);
  }
  return item;
}

// The people selected become everyone matching the ticked groups (no one, with nothing ticked). People can still be
// added or taken off one at a time after.
function selectByRoleFilter() {
  teamShown = new Set(availabilityRoles.size ? members.filter(matchesRoleFilter).map((member) => member.email) : []);
  renderFilters();
  renderWeek();
}

// If drawing the filter ever fails, it says so on the page instead of quietly leaving groups out.
function renderRoleFilters() {
  const panel = document.getElementById("role-filters");
  const head = el("div", "role-filters-head");
  head.append(el("span", "muted", "Ticking a group selects everyone in it."));
  if (availabilityRoles.size) {
    const clear = el("button", "link-button", "Clear");
    clear.type = "button";
    clear.addEventListener("click", () => {
      availabilityRoles = new Set();
      selectByRoleFilter();
    });
    head.append(clear);
  }
  const groups = el("div", "role-groups");
  for (const group of AVAILABILITY_FILTERS) {
    try {
      groups.append(filterBox(group, 0));
    } catch (error) {
      groups.append(el("div", "role-group error", `Couldn't show ${group.label} (${error.message}).`));
    }
  }
  panel.replaceChildren(head, groups, el("p", "muted role-filters-note", "Ticking a position and a training shows only people with both, such as RAs who are phlebotomists."));
}

function availabilityAllDay(iso) {
  const cell = el("div", "all-day");
  const holiday = staffHolidayOn(iso, staffHolidays);
  if (holiday) cell.append(el("div", "event event-holiday", `Staff holiday: ${holiday.name}`));
  // Only staff holidays stop visits, so USC's class holidays and breaks (such as Veterans Day) are shown plainly here.
  for (const event of eventsOn(iso)) cell.append(el("div", "event event-academic", event.name));
  return cell;
}

function renderAvailabilityColumn(column, iso, colorOf) {
  const from = weekLayout.firstHour * 60;
  const to = weekLayout.lastHour * 60;
  const people = candidatesOn(iso, staffingData(), (member) => teamShown.has(member.email));
  const items = people.flatMap((person) => freeIntervals(person, from, to)
    .filter(([start, end]) => end - start >= SNAP_MINUTES)
    .map(([start, end]) => ({ start: minutesToTime(start), end: minutesToTime(end), person })));
  for (const { block, lane, laneCount } of layoutDay(items)) {
    const times = `${formatTime(block.start)} – ${formatTime(block.end)}`;
    const node = el("div", "entry available");
    node.style.setProperty("--member", colorOf.get(block.person.name));
    placeBlock(node, block.start, block.end, lane, laneCount);
    node.title = `${block.person.name} is free ${times}`;
    node.append(el("strong", "", block.person.name), el("div", "", times));
    makeClickable(node, () => openAvailabilityDialog(iso, block.person));
    column.append(node);
  }
}

function openAvailabilityDialog(iso, person) {
  const member = members.find((item) => item.email === person.email) || person;
  const entry = directory.find((item) => item.email === person.email);
  const from = weekLayout.firstHour * 60;
  const to = weekLayout.lastHour * 60;
  const skills = normalizeSkills(member.skills);
  openDialog(entry && entry.lastName ? `${member.name} ${entry.lastName}` : member.name, [
    el("p", "muted", `${formatIsoWithDay(iso)} · ${titleOf(member)}`),
    el("p", "", `Free ${freeStretches(person, from, to).join(", ") || "at no point"} (between ${formatHour(weekLayout.firstHour)} and ${formatHour(weekLayout.lastHour)}).`),
    el("p", "", skills.length ? `Trained in: ${skills.join(", ")}` : "No training added yet."),
    el("p", "muted", "Free means nothing is on their schedule; check with them before counting on it."),
  ], [closeButton()]);
}

function unavailabilityAllDay(iso, colorOf) {
  const cell = el("div", "all-day");
  for (const event of eventsOn(iso)) cell.append(el("div", `event event-${event.kind}`, event.name));
  for (const block of outOfOfficeOn(iso)) {
    const label = block.status === "pending" ? "time off pending review" : "out of office";
    const chip = el("div", `event event-ooo${block.status === "pending" ? " pending" : ""}`, `${block.member}: ${label}${block.note ? ` (${block.note})` : ""}`);
    chip.style.setProperty("--member", colorOf.get(block.member));
    chip.title = `${formatIso(block.from)} – ${formatIso(block.to)}`;
    makeClickable(chip, () => openTimeOffDialog(block));
    cell.append(chip);
  }
  return cell;
}

function renderUnavailabilityColumn(column, date, colorOf) {
  const waiting = pendingEntryIds();
  for (const { block, lane, laneCount } of layoutDay([...blocksOn(date), ...partDayTimeOffOn(dateToIso(date))])) {
    const times = `${formatTime(block.start)} – ${formatTime(block.end)}`;
    if (block.type === "ooo") {
      const node = el("div", `entry time-off${block.status === "pending" ? " pending" : ""}`);
      node.style.setProperty("--member", colorOf.get(block.member));
      placeBlock(node, block.start, block.end, lane, laneCount);
      node.title = `${block.member} can't be in the lab ${times}`;
      node.append(el("strong", "", block.member), el("div", "", block.note || "Time off"), times);
      if (block.status === "pending") node.append(el("div", "entry-tag", "Waiting for review"));
      makeInteractive(node, { start: block.start, end: block.end, draggable: false, onOpen: () => openTimeOffDialog(block), onCommit: () => {} });
      column.append(node);
      continue;
    }
    const changing = !block.ghost && waiting.has(block.id);
    const entry = el("div", `entry${block.type === "conflict" ? " conflict" : ""}${block.ghost ? " ghost" : ""}${changing ? " has-pending" : ""}`);
    entry.style.setProperty("--member", colorOf.get(block.member));
    placeBlock(entry, block.start, block.end, lane, laneCount);
    entry.title = `${block.member} can't be in the lab ${times}`;
    entry.append(el("strong", "", block.member));
    if (block.type === "conflict") entry.append(el("div", "", block.note || "Standing conflict"));
    entry.append(times);
    if (block.ghost) entry.append(el("div", "entry-tag", "Waiting for review"));
    if (changing) entry.append(el("div", "entry-tag", "Change waiting for review"));
    makeInteractive(entry, {
      start: block.start,
      end: block.end,
      draggable: !block.ghost && canEditEntriesOf(block.ownerEmail),
      onOpen: () => (block.ghost ? openRequestDialog(block.requestId) : openEntryDialog(block, null, dateToIso(date))),
      onCommit: (start, end) => openEntryDialog(block, { start, end }, dateToIso(date)),
    });
    column.append(entry);
  }
}

// The Staffing calendar's all-day row: any staff holiday, and a way back to the usual slots once a day's are changed.
function labAllDay(iso) {
  const cell = el("div", "all-day");
  const holiday = staffHolidayOn(iso, staffHolidays);
  if (holiday) cell.append(el("div", "event event-holiday", `Staff holiday: ${holiday.name}`));
  if (referenceDays.some((day) => day.date === iso)) {
    const chip = el("div", "event event-cancelled", "Slots changed · Reset");
    chip.title = "Bring back this day's usual 9:00–11:00 Lab and 11:00–1:00 Scan slots";
    makeClickable(chip, async () => {
      try {
        await Store.deleteReferenceDay(iso);
        await refresh();
        setCalendarStatus("Usual slots back.");
      } catch (error) {
        setCalendarStatus(friendlyError(error), true);
      }
    });
    cell.append(chip);
  }
  return cell;
}

// A day's visits in time order. Default visits only exist up to 60 days ahead.
function visitsOn(iso) {
  return appointmentsOn(iso, appointments, staffHolidays, defaultVisitsThrough(new Date()))
    .sort((a, b) => visitWindow(a).start - visitWindow(b).start);
}

// When a day has more than one visit, each is numbered, so it's clear which one is being changed or cancelled.
function visitNumber(iso, appointment) {
  const visits = visitsOn(iso);
  return visits.length > 1 ? visits.findIndex((visit) => visitKey(visit) === visitKey(appointment)) + 1 : 0;
}

function visitTimesText(appointment) {
  const window = visitWindow(appointment);
  return `${clockTime(window.start)} – ${clockTime(window.end)}`;
}

function partsText(appointment) {
  return ["lab", "scan"].filter((kind) => appointment[kind])
    .map((kind) => `${kind === "lab" ? "Lab portion" : "Scan"} ${formatTime(appointment[kind].start)} – ${formatTime(appointment[kind].end)}`)
    .join(" · ");
}

// Only lab managers can see staffing, so only they see 🕒 [SEE TIME] (which needs a visit to be staffed).
function isStaffed(appointment) {
  return Boolean(staffingFor(appointment));
}

// A visit's time warnings as lines: 🕒 [SEE TIME] for unusual start times, and a shortened scan. Pass "lab" or "scan"
// for just that portion's.
function timeNotes(appointment, part) {
  const notes = unusualTimes(appointment, part, isStaffed(appointment)).map((note) => `${SEE_TIME} ${note}`);
  const short = part === "lab" ? "" : shortenedScan(appointment);
  if (short) notes.push(`${SHORTENED_SCAN}: ${short}`);
  return notes;
}

// Pass "lab" or "scan" to show just that portion's unusual times. While staffing, the times are flagged as they
// will be once it's approved.
function unusualNotice(appointment, kind) {
  const nodes = [];
  const notes = unusualTimes(appointment, kind, true);
  if (notes.length) {
    const box = el("div", "unusual-box");
    box.append(el("strong", "", `${SEE_TIME} These aren't the usual times:`));
    for (const note of notes) box.append(el("div", "", note));
    nodes.push(box);
  }
  const short = kind === "lab" ? "" : shortenedScan(appointment);
  if (short) nodes.push(el("div", "unusual-box shortened-box", `${SHORTENED_SCAN}: ${short}.`));
  return nodes;
}

// Booking (or cancelling one) always leaves the visit for a reviewer to confirm. `requestedStart` is a start time
// the booker asked for instead of the slot's, or "".
// A booker's note goes with their booking, and is cleared when a booking is cancelled. Cancelling one gives why
// (`cancelReason`), which is cleared when the slot is booked again.
function bookingFields(status, requestedStart = "", bookerNote = "", cancelReason = "") {
  return { booking: status, bookedBy: me.email, bookedByName: me.name, bookedAt: new Date().toISOString(), requestedStart, confirmed: false, bookerNote, cancelReason };
}

function staffingFor(appointment) {
  return staffing.find((doc) => doc.visitKey === visitKey(appointment)) || null;
}

// Who's staffing one part of a visit, shown to the whole lab on the Lab Calendar, such as "📝 Ann · 🩸 Ben · 🧪 Cat ·
// 👩‍💻 Dana" for the lab or "🧠 Ann, Ben · 🧲 Cat" for the scan. Lab managers go with the lab, or the scan on a
// scan-only visit, and are all there is for the wrap-up. Whoever does wanding/taping is only listed when they aren't
// already one of the scanners.
function staffLine(appointment, part, doc) {
  const names = (emails) => emails.filter(Boolean).map(nameFor).join(", ");
  const items = [];
  if (part === "lab") {
    const lab = doc.lab || {};
    if (lab.dryLab) items.push(`📝 ${nameFor(lab.dryLab)}`);
    if (lab.mobilePhlebotomy || lab.phlebotomy) items.push(`🩸 ${lab.mobilePhlebotomy ? "Mobile Phleb" : nameFor(lab.phlebotomy)}`);
    if (lab.wetLab) items.push(`🧪 ${nameFor(lab.wetLab)}`);
  } else if (part === "scan") {
    const scan = doc.scan || {};
    if (scan.lead || scan.support) items.push(`🧠 ${names([scan.lead, scan.support])}`);
    if (scan.wanding && scan.wanding !== scan.lead && scan.wanding !== scan.support) items.push(`🧲 ${nameFor(scan.wanding)}`);
  }
  if ((part === "lab" || part === "wrapUp" || !appointment.lab) && (doc.managers || []).length) items.push(`👩‍💻 ${names(doc.managers)}`);
  return items.join(" · ");
}

// The staffing of a visit as lines, for the visit's own window.
function staffedLines(appointment) {
  const doc = staffingFor(appointment);
  if (!doc) return [];
  const lines = assignmentLines(appointment, doc, nameFor);
  const all = [...lines.lab, ...lines.scan, ...lines.managers];
  return all.length ? [el("h4", "", "Staffed"), ...all.map((line) => el("div", "staffed-line", line))] : [];
}

// --- The Staffing calendar ---
// A reference for lab managers: every day, weekends and holidays included, has a 9:00–11:00 AM Lab slot and an
// 11:00 AM–1:00 PM Scan slot showing who's free to staff them. These aren't visits: changing or deleting one only
// changes this view, and booking and staffing happen on the Lab Calendar. A day whose slots are changed is saved as
// its whole list of slots.

const REFERENCE_SLOTS = [{ kind: "lab", ...DEFAULT_SLOTS.lab }, { kind: "scan", start: DEFAULT_SLOTS.scan.start, end: DEFAULT_SLOTS.scan.end }];

function referenceSlotsOn(iso) {
  const day = referenceDays.find((item) => item.date === iso);
  return (day ? day.slots : REFERENCE_SLOTS).map((slot, index) => ({ ...slot, index }));
}

// A slot is checked as part of a visit with the day's first slot of the other kind, so lab manager cover spans both.
function referenceVisit(iso, slot) {
  const slots = referenceSlotsOn(iso);
  const part = (kind) => {
    const found = slot.kind === kind ? slot : slots.find((item) => item.kind === kind);
    if (!found) return null;
    return kind === "scan" ? { start: found.start, end: found.end, wandingRequired: true } : { start: found.start, end: found.end };
  };
  return { lab: part("lab"), scan: part("scan") };
}

async function saveReferenceSlots(iso, slots) {
  await Store.saveReferenceDay(iso, { date: iso, slots: slots.map(({ kind, start, end }) => ({ kind, start, end })), updatedBy: me.email });
  await refresh();
}

// With `reference`, these are the faded slots on the Lab Calendar's empty days, under Show staffing info.
function renderLabColumn(column, iso, { reference = false } = {}) {
  const slots = referenceSlotsOn(iso);
  const items = slots.map((slot) => ({ start: slot.start, end: slot.end, slot }));
  for (const { block: item, lane, laneCount } of layoutDay(items)) {
    const { slot } = item;
    const result = evaluateSlot(iso, referenceVisit(iso, slot), slot.kind);
    const state = staffingState(result);
    const node = el("div", `slot slot-${state}${reference ? " slot-reference" : ""}`);
    placeBlock(node, item.start, item.end, lane, laneCount);
    node.append(
      el("strong", "", slot.kind === "lab" ? "Lab" : "Scan"),
      el("div", "slot-time", `${formatTime(item.start)} – ${formatTime(item.end)}`),
    );
    // At a glance: whether it can be staffed, and who's suggested. Clicking shows everyone who's free.
    node.append(el("div", `avail-status avail-status-${state}`, statusText(result)));
    const suggestion = suggestedStaff(iso, referenceVisit(iso, slot), slot.kind);
    if (suggestion) node.append(el("div", "slot-suggested", suggestion));
    makeInteractive(node, {
      start: item.start,
      end: item.end,
      draggable: true,
      onOpen: () => openReferenceDialog(iso, slot),
      onCommit: async (start, end) => {
        try {
          await saveReferenceSlots(iso, slots.map((other) => (other.index === slot.index ? { ...other, start, end } : other)));
          setCalendarStatus(`${slot.kind === "lab" ? "Lab" : "Scan"} slot moved to ${formatTime(start)} – ${formatTime(end)}.`);
        } catch (error) {
          renderWeek();
          setCalendarStatus(friendlyError(error), true);
        }
      },
    });
    column.append(node);
  }
}

// --- Availability summaries ---
// Each part of a visit starts as one line: whether it can be staffed (green, yellow for care needed, red if it
// can't), its times, and who's suggested. Clicking opens who's free for each role. Only the Staffing calendar explains
// what each role needs.

function statusText(result) {
  const state = staffingState(result);
  if (state === "problem") return "Can't be fully staffed";
  if (state === "ready") return "Able to be staffed";
  return result.tight ? "Tight timing" : (result.flags || [])[0] || "Needs care";
}

const GROUP_NAMES = {
  "Lead Scanners Available": "Lead scanners", "Support Scanners Available": "Second scanners",
  "Wanding/Taping Available": "Wanding/Taping", "Lab Manager": "Lab managers",
};

// The suggested person for each role, as "Bo (Dry Lab), Ann (Phlebotomy, Wet Lab)". The lab manager is listed with the
// lab (or the scan, for a scan-only visit).
function suggestedStaff(iso, appointment, kind) {
  const data = staffingData();
  // A visit's own staffing isn't counted; the Staffing calendar's slots aren't visits, so they have none.
  const counts = staffingCounts(staffing, iso, appointment.id || appointment.defaultFor ? visitKey(appointment) : "");
  const roles = new Map();
  const add = (email, role) => {
    if (email) roles.set(email, [...(roles.get(email) || []), role]);
  };
  if (kind === "lab") {
    const option = labOptions(iso, appointment.lab, data, counts, 1)[0];
    if (option) [[option.dryLab, "Dry Lab"], [option.phlebotomy, "Phlebotomy"], [option.wetLab, "Wet Lab"]].forEach(([email, role]) => add(email, role));
  } else {
    const option = scanOptions(iso, appointment.scan, data, counts, 1)[0];
    if (option) [[option.lead, "Lead scanner"], [option.support, "Second scanner"], [option.wanding, "Wanding/Taping"]].forEach(([email, role]) => add(email, role));
  }
  if (kind === "lab" || !appointment.lab) {
    const managers = managerOptions(iso, appointment, data, counts, 1)[0];
    for (const email of managers ? managers.managers : []) add(email, "Lab manager");
  }
  return [...roles].map(([email, list]) => `${nameFor(email)} (${list.join(", ")})`).join(", ");
}

function availabilitySection(title, className, lines) {
  const section = el("div", `avail-section ${className}`);
  section.append(el("h4", "", title));
  for (const line of lines) section.append(typeof line === "string" ? el("div", "", line) : line);
  return section;
}

// One part's summary, which opens to the details. `explain` adds what each role needs (the Staffing calendar only).
function availabilitySummary(iso, appointment, kind, { open = false, explain = false } = {}) {
  const result = evaluateSlot(iso, appointment, kind);
  const state = staffingState(result);
  const slot = appointment[kind];
  const box = el("details", `avail avail-${state}`);
  box.open = open;
  const summary = el("summary", "avail-summary");
  const suggestion = suggestedStaff(iso, appointment, kind);
  summary.append(
    el("span", `avail-status avail-status-${state}`, statusText(result)),
    el("span", "avail-part", `${kind === "lab" ? "Lab" : "Scan"} · ${formatTime(slot.start)} – ${formatTime(slot.end)}`),
    el("span", "avail-suggested", suggestion ? `Suggested: ${suggestion}` : "No one to suggest"),
  );
  box.append(summary);
  const body = el("div", "avail-body");
  if (kind === "scan" && shortenedScan(appointment)) body.append(el("div", "unusual-box shortened-box", `${SHORTENED_SCAN}: ${shortenedScan(appointment)}.`));
  if (result.problems.length) body.append(availabilitySection("Can't be fully staffed", "avail-problems", result.problems));
  if (state !== "problem" && result.tight && result.timing) body.append(availabilitySection("Timing", "avail-care", [result.timing]));
  if (state !== "problem" && (result.warnings || []).length) body.append(availabilitySection("Watch out for", "avail-care", result.warnings));
  const free = el("div", "avail-section");
  free.append(el("h4", "", "Who's free"));
  const rows = el("dl", "avail-roles");
  for (const group of result.groups) {
    rows.append(el("dt", "", GROUP_NAMES[group.label] || group.label),
      el("dd", group.people.length ? "" : "muted", group.people.map((person) => `${person.name}${person.limited ? "*" : ""}`).join(", ") || "No one"));
  }
  free.append(rows);
  body.append(free);
  if ((result.notes || []).length) body.append(availabilitySection("* Only free part of the time", "avail-notes", result.notes));
  if (explain) {
    const needs = kind === "lab"
      ? ["Dry Lab: someone for the whole slot.", "Phlebotomy: 30 minutes at any point in the slot.", "Wet Lab: 2 hours, starting within 30 minutes after phlebotomy ends (it can run past the slot), by someone other than Dry Lab.", "Without an Experienced Phlebotomist there's a warning; with only a Training Phlebotomist, mobile phlebotomy has to be booked."]
      : ["Two scanners. Auxiliary Support Scanning only counts alongside Level 2 Scanning, and outside weekdays 8 AM–5 PM one needs Level 2 Scanning.", "Someone for wanding/taping."];
    body.append(availabilitySection("What's needed", "avail-explain", [...needs, "A lab manager for the whole visit (handing off is fine), or at least the wrap-up after the scan."]));
  }
  box.append(body);
  return box;
}

// The Lab Calendar's visits show who's available for each part, so lab managers can see it while confirming and staffing.
function visitAvailability(iso, appointment) {
  const box = el("div", "visit-availability");
  box.append(el("h3", "", "Availability"));
  for (const kind of ["lab", "scan"].filter((name) => appointment[name])) box.append(availabilitySummary(iso, appointment, kind));
  return box;
}

function openReferenceDialog(iso, slot) {
  const slots = referenceSlotsOn(iso);
  const times = timeRange(slot.start, slot.end);
  const title = slot.kind === "lab" ? "Lab Slot" : "Scan Slot";
  const body = [
    el("p", "muted", `${formatIsoWithDay(iso)} · For reference only: this isn't a visit, and changing or deleting it doesn't change the Lab Calendar.`),
    times.node,
  ];
  if (slot.kind === "scan" && isOffHours(iso, slot.start, slot.end)) {
    body.push(el("p", "notice", "This scan is outside regular hours (weekdays 8 AM–5 PM), so someone with Level 2 Scanning is required."));
  }
  body.push(availabilitySummary(iso, referenceVisit(iso, slot), slot.kind, { open: true, explain: true }));
  openDialog(title, body, [
    dialogButton("Save", "primary", async () => {
      const range = times.read();
      await saveReferenceSlots(iso, slots.map((other) => (other.index === slot.index ? { ...other, ...range } : other)));
      return "Saved.";
    }),
    confirmingButton("Delete", "Click again to delete it", "secondary danger", async () => {
      await saveReferenceSlots(iso, slots.filter((other) => other.index !== slot.index));
      return `${slot.kind === "lab" ? "Lab" : "Scan"} slot deleted from the Staffing calendar.`;
    }),
    closeButton(),
  ]);
}

// Dragging across empty time on the Staffing calendar adds a slot to check.
function openNewReferenceDialog(iso, start, end) {
  const times = timeRange(start, end);
  const choice = el("fieldset", "mode");
  choice.append(el("legend", "", "Which kind of slot?"));
  const radios = [["lab", "Lab"], ["scan", "Scan"]].map(([value, text], index) => {
    const radio = el("input");
    radio.type = "radio";
    radio.name = "new-reference-kind";
    radio.value = value;
    radio.checked = index === 0;
    const label = el("label");
    label.append(radio, text);
    choice.append(label);
    return radio;
  });
  openDialog("Add a Slot to Check", [el("p", "muted", `${formatIsoWithDay(iso)} · For reference only, to see who's free. It isn't a visit.`), choice, times.node], [
    dialogButton("Add slot", "primary", async () => {
      const kind = radios.find((radio) => radio.checked).value;
      await saveReferenceSlots(iso, [...referenceSlotsOn(iso), { kind, ...times.read() }]);
      return "Slot added.";
    }),
    closeButton(),
  ]);
}

// --- Who can staff a visit ---

function staffingData() {
  return { members, availability, timeOff, semesters, events };
}

function availablePeople(iso, start, end) {
  return peopleAvailable(iso, start, end, staffingData());
}

function evaluateSlot(iso, appointment, kind) {
  return evaluateVisitPart(iso, appointment, kind, staffingData());
}

// --- Clicking and dragging on the calendar ---

function minutesToTime(minutes) {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, minutes));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

function snapMinutes(minutes) {
  return Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES;
}

function pixelsToMinutes(pixels) {
  const hourHeight = parseFloat(getComputedStyle(calendarEl).getPropertyValue("--hour-height")) || 52;
  return (pixels / hourHeight) * 60;
}

function makeClickable(node, onOpen) {
  node.classList.add("clickable");
  node.tabIndex = 0;
  node.setAttribute("role", "button");
  node.addEventListener("click", onOpen);
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen();
    }
  });
}

// A click opens the details. Dragging moves the block, and dragging its top or bottom edge changes when it starts or ends.
// Without `resizable`, a draggable block can only be moved, not made longer or shorter. On a touchscreen nothing drags,
// so a slip of the finger can't change a time: a tap opens the details, where times are changed by hand.
function makeInteractive(node, { start, end, draggable, resizable = true, onOpen, onCommit }) {
  node.classList.add("clickable");
  node.tabIndex = 0;
  node.setAttribute("role", "button");
  node.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onOpen();
    }
  });
  if (draggable) {
    node.classList.add("draggable");
    if (resizable) node.append(el("div", "entry-resize entry-resize-top"), el("div", "entry-resize"));
  }
  node.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const edge = event.target.classList.contains("entry-resize")
      ? (event.target.classList.contains("entry-resize-top") ? "start" : "end")
      : null;
    const originY = event.clientY;
    const startMinutes = toMinutes(start);
    const endMinutes = toMinutes(end);
    const lowest = weekLayout.firstHour * 60;
    const highest = weekLayout.lastHour * 60;
    let newStart = startMinutes;
    let newEnd = endMinutes;
    let moved = false;
    const drags = draggable && event.pointerType !== "touch";
    if (drags) node.setPointerCapture(event.pointerId);

    const onMove = (moveEvent) => {
      if (Math.abs(moveEvent.clientY - originY) > 4) moved = true;
      if (!drags || !moved) return;
      const delta = snapMinutes(pixelsToMinutes(moveEvent.clientY - originY));
      if (edge === "start") {
        newStart = Math.max(lowest, Math.min(endMinutes - SNAP_MINUTES, startMinutes + delta));
      } else if (edge === "end") {
        newEnd = Math.max(startMinutes + SNAP_MINUTES, Math.min(highest, endMinutes + delta));
      } else {
        const length = endMinutes - startMinutes;
        newStart = Math.max(lowest, Math.min(highest - length, startMinutes + delta));
        newEnd = newStart + length;
      }
      node.classList.add("dragging");
      node.style.top = positionFor(newStart);
      node.style.height = heightFor(minutesToTime(newStart), minutesToTime(newEnd));
    };
    const onEnd = (endEvent) => {
      node.removeEventListener("pointermove", onMove);
      node.removeEventListener("pointerup", onEnd);
      node.removeEventListener("pointercancel", onEnd);
      if (endEvent.type === "pointercancel") {
        renderWeek();
      } else if (!moved) {
        onOpen();
      } else if (!drags) {
        return;
      } else if (newStart !== startMinutes || newEnd !== endMinutes) {
        onCommit(minutesToTime(newStart), minutesToTime(newEnd));
      } else {
        renderWeek();
      }
    };
    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerup", onEnd);
    node.addEventListener("pointercancel", onEnd);
  });
}

// Dragging across empty space marks out a new block. Touch is left for scrolling.
function enableCreate(column, iso, onCreate) {
  column.addEventListener("pointerdown", (event) => {
    if (event.target !== column || event.button !== 0 || event.pointerType === "touch") return;
    const top = column.getBoundingClientRect().top;
    const minuteAt = (clientY) => Math.max(weekLayout.firstHour * 60, Math.min(weekLayout.lastHour * 60,
      Math.floor((weekLayout.firstHour * 60 + pixelsToMinutes(clientY - top)) / SNAP_MINUTES) * SNAP_MINUTES));
    const anchor = minuteAt(event.clientY);
    let from = anchor;
    let to = anchor + SNAP_MINUTES;
    const ghost = el("div", "create-ghost");
    column.append(ghost);
    column.setPointerCapture(event.pointerId);
    const draw = () => {
      ghost.style.top = positionFor(from);
      ghost.style.height = heightFor(minutesToTime(from), minutesToTime(to));
      ghost.textContent = `${formatTime(minutesToTime(from))} – ${formatTime(minutesToTime(to))}`;
    };
    draw();

    const onMove = (moveEvent) => {
      const current = minuteAt(moveEvent.clientY);
      from = Math.min(anchor, current);
      to = Math.max(anchor + SNAP_MINUTES, current + (current >= anchor ? SNAP_MINUTES : 0));
      draw();
    };
    const onEnd = (endEvent) => {
      column.removeEventListener("pointermove", onMove);
      column.removeEventListener("pointerup", onEnd);
      column.removeEventListener("pointercancel", onEnd);
      ghost.remove();
      if (endEvent.type === "pointerup" && to - from >= 30) onCreate(iso, minutesToTime(from), minutesToTime(to));
    };
    column.addEventListener("pointermove", onMove);
    column.addEventListener("pointerup", onEnd);
    column.addEventListener("pointercancel", onEnd);
  });
}

// --- Dialogs ---

function setCalendarStatus(text, isError) {
  const status = document.getElementById("calendar-status");
  status.textContent = text;
  status.classList.toggle("error", Boolean(isError));
}

function setDialogStatus(text, isError) {
  const status = document.getElementById("dialog-status");
  status.textContent = text;
  status.classList.toggle("error", Boolean(isError));
}

// Counts dialogs opened, so an action that goes on to open the next dialog (such as Confirm and staff) leaves it open.
let dialogsOpened = 0;

function openDialog(title, body, actions) {
  dialogsOpened++;
  document.getElementById("dialog-title").textContent = title;
  document.getElementById("dialog-body").replaceChildren(...body);
  document.getElementById("dialog-actions").replaceChildren(...actions.filter(Boolean));
  setDialogStatus("");
  if (!dialogEl.open) dialogEl.showModal();
}

// Runs an action from a dialog. The dialog closes when it succeeds and stays open with the error when it doesn't.
async function runDialogAction(button, action) {
  button.disabled = true;
  const opened = dialogsOpened;
  try {
    const message = await action();
    if (dialogsOpened === opened) dialogEl.close();
    if (message) setCalendarStatus(message);
  } catch (error) {
    // Going back from the email pop-up isn't an error: the dialog just stays as it was.
    setDialogStatus(friendlyError(error), !error.calledOff);
  } finally {
    button.disabled = false;
  }
}

function dialogButton(text, className, action) {
  const button = el("button", className, text);
  button.type = "button";
  button.addEventListener("click", () => runDialogAction(button, action));
  return button;
}

// Asks for a second click before doing something hard to undo, such as cancelling a visit.
function confirmingButton(text, confirmText, className, action) {
  const button = el("button", className, text);
  button.type = "button";
  let armed = false;
  button.addEventListener("click", () => {
    if (armed) return runDialogAction(button, action);
    armed = true;
    button.textContent = confirmText;
    return undefined;
  });
  return button;
}

// A dialog button that opens another dialog in its place.
function switchButton(text, className, open) {
  const button = el("button", className, text);
  button.type = "button";
  button.addEventListener("click", open);
  return button;
}

// Dialogs close with their X, Escape or a click outside them, so they don't need a Close button as well.
function closeButton() {
  return null;
}

// Clicking outside a dialog (on the dimmed page) closes it. A drag that starts inside and ends outside doesn't.
function closeOnOutsideClick(dialog) {
  let startedOutside = false;
  const outside = (event) => {
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  dialog.addEventListener("pointerdown", (event) => { startedOutside = event.target === dialog && outside(event); });
  dialog.addEventListener("click", (event) => {
    if (startedOutside && event.target === dialog && outside(event)) dialog.close();
    startedOutside = false;
  });
}

function labeled(text, control) {
  const label = el("label", "field");
  label.append(text, control);
  return label;
}

function inputOf(type, value) {
  const input = el("input");
  input.type = type;
  input.value = value || "";
  return input;
}

function timeRange(start, end) {
  const startInput = inputOf("time", start);
  const endInput = inputOf("time", end);
  const node = el("div", "field-row");
  node.append(labeled("Start", startInput), labeled("End", endInput));
  return {
    node,
    read() {
      if (!validTime(startInput.value) || !validTime(endInput.value) || endInput.value <= startInput.value) {
        throw new Error("The end time must be after the start time.");
      }
      return { start: startInput.value, end: endInput.value };
    },
  };
}

function daysPicker(selectedDays) {
  const node = el("div", "row-days");
  for (const day of DAYS) {
    const label = el("label", "day-check");
    const box = el("input");
    box.type = "checkbox";
    box.value = day;
    box.checked = selectedDays.includes(day);
    label.append(box, day);
    node.append(label);
  }
  return { node, read: () => [...node.querySelectorAll("input:checked")].map((box) => box.value) };
}

// How often a standing conflict repeats (see repeatsOn), and for monthly ones which week of the month.
function frequencyPicker() {
  const selectOf = (choices) => {
    const select = el("select");
    for (const [value, text] of choices) {
      const option = el("option", "", text);
      option.value = String(value);
      select.append(option);
    }
    return select;
  };
  const often = selectOf(FREQUENCIES);
  const week = selectOf(MONTH_WEEKS);
  const weekField = labeled("Week of the month", week);
  const update = () => {
    weekField.hidden = often.value !== "monthly";
  };
  often.addEventListener("change", update);
  update();
  return {
    nodes: [labeled("How often", often), weekField],
    // A new monthly one defaults to the week of the month its start date is in.
    set(entry, startIso = "") {
      often.value = entry.repeat || "";
      week.value = String(entry.monthWeek || (startIso ? Math.min(4, Math.ceil(Number(startIso.slice(8)) / 7)) : 1));
      update();
    },
    read: () => (often.value === "monthly" ? { repeat: "monthly", monthWeek: Number(week.value) } : often.value ? { repeat: often.value } : {}),
  };
}

function describeFrequency(block) {
  if (block.repeat === "monthly") return `the ${(MONTH_WEEKS.find(([value]) => value === block.monthWeek) || [, ""])[1].toLowerCase()} week of each month`;
  return (FREQUENCIES.find(([value]) => value === (block.repeat || "")) || FREQUENCIES[0])[1].toLowerCase();
}

// `iso` is the day it was opened from on the calendar, so a repeating entry can be removed for just that day.
function openEntryDialog(block, proposed, iso = "") {
  const entry = availability.find((item) => item.id === block.id) || block;
  const kindLabel = entry.type === "class" ? "Class" : "Standing Conflict";
  if (!canEditEntriesOf(entry.ownerEmail)) {
    openDialog(`${block.member}: ${kindLabel.toLowerCase()}`, [el("p", "", describeEntry(entry))], [closeButton()]);
    return;
  }
  const days = daysPicker(entry.days);
  const times = timeRange(proposed ? proposed.start : entry.start, proposed ? proposed.end : entry.end);
  const body = [el("p", "muted", describeEntry(entry))];
  if (pendingEntryIds().has(entry.id)) body.push(el("p", "notice", "A change to this entry is already waiting for review."));
  if (proposed) body.push(el("p", "notice", "Check the new times, then save to keep them."));
  body.push(labeled("Days", days.node), times.node);
  let noteInput = null;
  if (entry.type === "conflict") {
    noteInput = inputOf("text", entry.note || "");
    noteInput.maxLength = 60;
    body.push(labeled("Notes/Reason", noteInput));
  }
  if (changesNeedReview()) {
    body.push(el("p", "muted", "Changes go to a reviewer. Your current times stay in place until the change is approved."));
  } else if (isGrad()) {
    body.push(el("p", "muted", "Changes save straight away, and reviewers are emailed about them."));
  }
  const title = entry.ownerEmail === me.email ? `Edit ${kindLabel}` : `Edit ${nameFor(entry.ownerEmail)}'s ${kindLabel}`;
  openDialog(title, body, [
    dialogButton(changesNeedReview() ? "Send for review" : "Save", "primary", async () => {
      const updated = { ...withoutId(entry), days: days.read(), ...times.read() };
      if (noteInput) {
        updated.note = noteInput.value.trim();
        if (!updated.note) throw new Error("Please add Notes/Reason.");
      }
      checkRows([updated]);
      const message = await proposeChange({ updates: [{ id: entry.id, data: updated }] }, `Change "${describeEntry(entry)}" to "${describeEntry(updated)}"`);
      await refresh();
      return message;
    }),
    dialogButton("Remove", "secondary danger", async () => {
      // A repeating entry opened from a day on the calendar can be removed for just that day, or every time.
      const which = iso ? await askChoice("Remove", `Remove ${entry.type === "class" ? "this class" : "this standing conflict"} just on ${formatIsoWithDay(iso)}, or every time?`, [
        ["day", `Just ${formatIsoWithDay(iso)}`],
        ["all", "Every time (the whole entry)"],
      ]) : "all";
      if (!which) {
        const stop = new Error("Nothing was removed.");
        stop.calledOff = true;
        throw stop;
      }
      const message = which === "day"
        ? await proposeChange({ updates: [{ id: entry.id, data: { ...withoutId(entry), skipDates: [...new Set([...(entry.skipDates || []), iso])].sort() } }] },
          `Remove "${describeEntry(entry)}" on ${formatIso(iso)} only`)
        : await proposeChange({ deletes: [entry.id] }, `Remove "${describeEntry(entry)}"`);
      await refresh();
      return message;
    }),
    dialogButton("Edit all details", "secondary", async () => {
      if (isReviewer()) setActingFor(entry.ownerEmail);
      startEditing("availability", entry);
    }),
    closeButton(),
  ]);
}

function semesterContaining(iso) {
  return semesters.find((semester) => semester.classesBegin <= iso && iso <= semester.classesEnd) || null;
}

function openNewConflictDialog(iso, start, end) {
  const semester = semesterContaining(iso);
  const repeat = el("select");
  const options = [
    ["once", "Doesn't repeat (one time only)"],
    ["until", "Until a date"],
    ...(semester ? [["semester", `Until the last day of ${semester.name} classes (${formatIso(semester.classesEnd)})`]] : []),
    ["forever", "With no end date"],
  ];
  for (const [value, text] of options) {
    const option = el("option", "", text);
    option.value = value;
    repeat.append(option);
  }
  repeat.value = "once";

  const days = daysPicker([DAYS[(isoWeekday(iso) + 6) % 7]]);
  const times = timeRange(start, end);
  const dateInput = inputOf("date", iso);
  const untilInput = inputOf("date", "");
  const noteInput = inputOf("text", "");
  noteInput.maxLength = 60;
  const daysField = labeled("Days", days.node);
  const dateField = labeled("Date", dateInput);
  const untilField = labeled("Repeat until", untilInput);
  const help = el("p", "muted");
  const frequency = frequencyPicker();
  frequency.set({}, iso);
  const frequencyField = el("div");
  frequencyField.append(...frequency.nodes);

  const update = () => {
    const once = repeat.value === "once";
    daysField.hidden = once;
    frequencyField.hidden = once;
    untilField.hidden = repeat.value !== "until";
    dateField.firstChild.textContent = once ? "Date" : "Starts";
    help.textContent = once
      ? ownTimeOffNeedsReview()
        ? "A one-time time is sent as a time off request, so a reviewer approves it before it counts."
        : "A one-time time is saved as time off."
      : "This repeats on the days you choose, as often as you choose, and is saved straight away.";
  };
  // The label's text is its first child, so it can change between "Date" and "Starts".
  dateField.replaceChildren(el("span", "", "Date"), dateInput);
  repeat.addEventListener("change", update);
  update();

  openDialog("Add a Time You Can't Be in the Lab", [
    labeled("Repeats", repeat),
    frequencyField,
    daysField,
    times.node,
    dateField,
    untilField,
    labeled("Notes/Reason", noteInput),
    help,
  ], [
    dialogButton("Save", "primary", async () => {
      const note = noteInput.value.trim();
      const from = dateInput.value;
      if (!from) throw new Error("Please choose a date.");
      if (!note) throw new Error("Please add Notes/Reason.");
      if (repeat.value === "once") {
        const message = await saveTimeOffFor(me.email, null, { from, to: from, note, ...times.read() });
        await refresh();
        return message;
      }
      const row = { days: days.read(), ...times.read() };
      checkRows([row]);
      const often = frequency.read();
      let to = "";
      if (repeat.value === "until") {
        to = untilInput.value;
        if (!to) throw new Error("Please choose when it stops repeating.");
      } else if (repeat.value === "semester") {
        to = semester.classesEnd;
      }
      if (to && to < from) throw new Error("It has to stop repeating on or after the day it starts.");
      await Store.applyClassPlan({ creates: conflictDocs(me.email, { from, to, rows: [row], note, often }) });
      await refresh();
      return "Saved.";
    }),
    closeButton(),
  ]);
}

function openTimeOffDialog(block) {
  const request = timeOff.find((item) => item.id === block.id) || block;
  const body = [el("p", "", `${block.member}: ${describeTimeOff(request)}`), el("div", `status-badge status-${request.status}`, STATUS_LABELS[request.status])];
  if (request.reviewNote) body.push(el("p", "muted", `Reviewer's note: ${request.reviewNote}`));
  const actions = [];
  if (canEditEntriesOf(request.ownerEmail)) {
    if (isReviewer() && request.status === "pending" && request.ownerEmail !== me.email) {
      actions.push(dialogButton("Review requests", "primary", async () => openReviewTab()));
    }
    actions.push(dialogButton(request.ownerEmail === me.email ? "Edit request" : "Edit", "secondary", async () => {
      if (isReviewer()) setActingFor(request.ownerEmail);
      startEditing("timeOff", request);
    }));
    actions.push(dialogButton(request.status === "approved" ? "Cancel time off" : "Cancel request", "secondary danger", async () => {
      await Store.deleteTimeOff(request.id);
      await refresh();
      return "Time off cancelled.";
    }));
  }
  actions.push(closeButton());
  openDialog("Time Off", body, actions);
}

function openRequestDialog(requestId) {
  const request = changeRequests.find((item) => item.id === requestId);
  if (!request) return;
  const actions = [];
  if (request.ownerEmail === me.email) {
    actions.push(dialogButton("Cancel request", "secondary danger", async () => {
      await Store.deleteChangeRequest(request.id);
      await refresh();
      return "Request cancelled.";
    }));
  }
  if (isReviewer()) actions.push(dialogButton("Review requests", "primary", async () => openReviewTab()));
  actions.push(closeButton());
  openDialog("Change Waiting for Review", [el("p", "", `${nameFor(request.ownerEmail)}: ${request.summary}`)], actions);
}

function openReviewTab() {
  showPage("manage");
  reviewFilter = "pending";
  renderReviewList();
  showManageTab("review");
}

function showManageTab(tab) {
  // Outside Lab Management Mode, the PI only has My Settings here.
  if (!isReviewer()) tab = "settings";
  for (const button of document.querySelectorAll(".manage-tab")) button.hidden = !isReviewer() && button.dataset.manage !== "settings";
  document.getElementById("manage-heading").textContent = isReviewer() ? "Lab Management" : "My Settings";
  document.getElementById("manage-intro").hidden = !isReviewer();
  // Website management is drawn when it's opened, not on every refresh, so edits in progress aren't lost.
  if (tab === "website") renderWebsiteManagement();
  for (const button of document.querySelectorAll(".manage-tab")) {
    button.setAttribute("aria-selected", String(button.dataset.manage === tab));
    document.getElementById(`manage-${button.dataset.manage}`).hidden = button.dataset.manage !== tab;
  }
  setStatus("");
}

function appointmentData(appointment, changes) {
  const merged = { ...appointment, ...changes };
  return {
    date: merged.date,
    ...(merged.defaultFor ? { defaultFor: merged.defaultFor } : {}),
    cancelled: Boolean(merged.cancelled),
    lab: merged.lab || null,
    scan: merged.scan || null,
    ...(merged.booking
      ? { booking: merged.booking, bookedBy: merged.bookedBy, bookedByName: merged.bookedByName || "", bookedAt: merged.bookedAt }
      : {}),
    ...(merged.requestedStart ? { requestedStart: merged.requestedStart } : {}),
    ...(merged.confirmed ? { confirmed: true, confirmedBy: merged.confirmedBy, confirmedAt: merged.confirmedAt } : {}),
    ...(merged.bookerNote ? { bookerNote: merged.bookerNote } : {}),
    ...(merged.cancelReason && merged.booking === "rebooking" ? { cancelReason: merged.cancelReason } : {}),
    ...(merged.labNote ? { labNote: merged.labNote } : {}),
    ...(merged.scanNote ? { scanNote: merged.scanNote } : {}),
  };
}

function shiftClock(time, minutes) {
  return time ? minutesToTime(toMinutes(time) + minutes) : time;
}

async function setBooking(appointment, status, requestedStart = "", bookerNote = "", cancelReason = "") {
  await Store.bookVisit(appointment, bookingFields(status, requestedStart, bookerNote, cancelReason));
  pingSync();
  await refresh();
}

// Cancelling a booking opens the slot again for rebooking, and lab managers are emailed, with the reason it has to be
// given.
async function cancelBooking(appointment) {
  const reason = await askReason("Cancel Booking", "Why was this booking cancelled? The lab managers see this in their email.");
  if (reason === null) {
    const stop = new Error("Nothing was changed.");
    stop.calledOff = true;
    throw stop;
  }
  await confirmEmails("Cancel Booking", [cancellationGroup(appointment.date, appointment, "rebooking")]);
  await setBooking(appointment, "rebooking", "", "", reason);
}

// Cancelling a visit also removes its staffing, which takes it off the Confirmed Visits calendar.
async function cancelAppointment(appointment) {
  const doc = staffingFor(appointment);
  await confirmEmails("Cancel Visit", [
    cancellationGroup(appointment.date, appointment, "cancelled"),
    staffGroup(appointment.date, visitKey(appointment), { appointment, doc }, {}, { cancelled: true }),
  ]);
  if (doc) await Store.deleteStaffing(visitKey(appointment));
  if (appointment.defaultFor) await Store.saveAppointment(appointment, appointmentData(appointment, { cancelled: true }));
  else await Store.deleteAppointment(appointment.id);
  pingSync();
  await refresh();
  return "Visit cancelled.";
}

async function cancelSlot(appointment, kind) {
  const other = kind === "lab" ? "scan" : "lab";
  if (!appointment[other]) return cancelAppointment(appointment);
  const doc = staffingFor(appointment);
  const remaining = { ...appointment, [kind]: null };
  await confirmEmails(`Cancel ${kind === "lab" ? "Lab" : "Scan"}`, [
    staffGroup(appointment.date, visitKey(appointment), { appointment, doc }, { appointment: remaining, doc: doc && { ...doc, [kind]: null } }),
  ]);
  await Store.saveAppointment(appointment, appointmentData(appointment, { [kind]: null }));
  if (doc) await Store.saveStaffing(doc.visitKey, { ...withoutId(doc), [kind]: null });
  pingSync();
  await refresh();
  return `${SLOT_TITLES[kind]} cancelled.`;
}

// Links in emails end in #visit=<key>, which opens that visit on the Lab Calendar.
function openVisitFromLink(key) {
  const date = key.startsWith("default-") ? key.slice("default-".length) : (appointments.find((appointment) => appointment.id === key) || {}).date;
  const appointment = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? visitsOn(date).find((visit) => visitKey(visit) === key) : null;
  if (!appointment) {
    setCalendarStatus("That visit from the email has been cancelled or isn't on the schedule.", true);
    return;
  }
  const [y, month, day] = date.split("-").map(Number);
  showPage("calendar");
  goTo(new Date(y, month - 1, day));
  openLabCalendarDialog(date, appointment);
}

function staffingSummary(iso, appointment) {
  const box = el("div", "staffing-summary");
  box.append(el("h3", "", "Staffing"));
  const doc = staffingFor(appointment);
  if (!doc) {
    box.append(el("p", "muted", "Not staffed yet. Choose Staff this visit to pick from suggested options."));
    return box;
  }
  const lines = assignmentLines(appointment, doc, nameFor);
  for (const line of [...lines.lab, ...lines.scan, ...lines.managers]) box.append(el("p", "", line));
  const check = checkAssignment(iso, appointment, doc, staffingData());
  if (check.issues.length) {
    const issues = el("div", "slot-issues");
    issues.append(el("strong", "", "Staffing conflicts:"));
    for (const issue of check.issues) issues.append(el("div", "", issue));
    box.append(issues);
  }
  for (const warning of check.warnings) box.append(el("p", "notice", warning));
  box.append(el("p", "muted", `Approved by ${nameFor(doc.approvedBy)}. It's on the Confirmed Visits calendar.`));
  return box;
}

// --- Who's emailed about an action ---
// Before anything that sends an email, a pop-up lists who'll get it. People can be left off, every email skipped, or
// a message added. The choices are saved (emailChoices) before the change itself, so the Apps Script has them when it
// sends. A group is { kind, ref, label, recipients: [{ email, name }], off }: `kind` and `ref` say which of the Apps
// Script's emails it is, and `off` explains when those emails are switched off for now.

function reviewerList() {
  return isReviewer() ? members.filter(actsAsLabManager) : reviewerContacts.filter(actsAsLabManager);
}

// The reviewers the Apps Script emails about `kind`: those who haven't turned it off, other than `owner`, who did it.
function reviewersFor(kind, owner) {
  return reviewerList().filter((member) => wantsEmail(member, kind) && member.email !== owner)
    .map((member) => ({ email: member.email, name: member.name, pi: member.role === "pi" }));
}

function emailChoiceId(kind, ref) {
  return `${kind}__${ref}`.replace(/\//g, "_");
}

// Resolves with the choices to save, or null if the person went back.
function askEmails(title, groups) {
  const shown = groups.filter((group) => group.recipients.length);
  if (!shown.length) return Promise.resolve([]);
  const dialog = document.getElementById("email-dialog");
  const body = document.getElementById("email-dialog-body");
  const actions = document.getElementById("email-dialog-actions");
  document.getElementById("email-dialog-title").textContent = title;
  return new Promise((resolve) => {
    const boxes = [];
    const nodes = [el("p", "", "This sends an email notification. Untick anyone who shouldn't get it.")];
    for (const group of shown) {
      const section = el("div", "email-group");
      section.append(el("h3", "", group.label));
      if (group.off) section.append(el("p", "notice", group.off));
      // The PI only gets these because they turned on Lab Management Mode, so they start unticked, with a clear note,
      // so lab management work doesn't reach them by accident.
      const pi = group.recipients.find((person) => person.pi);
      if (pi) {
        const warning = el("div", "pi-warning");
        warning.append(el("strong", "", `This would also email ${pi.name}, the PI.`), el("div", "", "They're in Lab Management Mode with this email turned on. They're unticked so they aren't bothered by accident: tick them only if they need to know."));
        section.append(warning);
      }
      for (const person of group.recipients) {
        const box = el("input");
        box.type = "checkbox";
        box.checked = !person.pi;
        const label = el("label", "check-field");
        label.append(box, `${person.name} (${person.email})${person.pi ? " · PI" : ""}`);
        section.append(label);
        // Staff emails can be read, and reworded, before they go.
        let text = null;
        if (person.email_text) {
          const toggle = el("button", "link-button email-edit-toggle", "See or edit email");
          toggle.type = "button";
          const editor = el("div", "email-preview");
          editor.hidden = true;
          text = el("textarea", "email-preview-text");
          text.rows = 4;
          text.maxLength = 2000;
          text.value = person.email_text.body;
          editor.append(el("div", "muted", person.email_text.greeting), text,
            el("div", "muted", "Your Google Calendar has been updated to match. Questions? Ask the lab manager."));
          toggle.addEventListener("click", () => {
            editor.hidden = !editor.hidden;
            toggle.textContent = editor.hidden ? "See or edit email" : "Hide email";
          });
          box.addEventListener("change", () => { toggle.hidden = !box.checked; if (!box.checked) editor.hidden = true; });
          section.append(toggle, editor);
        }
        boxes.push({ group, person, box, text });
      }
      nodes.push(section);
    }
    const noneBox = el("input");
    noneBox.type = "checkbox";
    const noneLabel = el("label", "check-field email-none");
    noneLabel.append(noneBox, "Don't send any email notifications");
    noneBox.addEventListener("change", () => {
      for (const { box } of boxes) box.disabled = noneBox.checked;
    });
    const message = el("textarea", "email-message");
    message.maxLength = 1000;
    message.rows = 3;
    message.placeholder = "Optional. It's added to the email.";
    nodes.push(noneLabel, labeled("Add a message", message));
    body.replaceChildren(...nodes);
    // Resolved before closing, so closing (which also resolves, for Escape) can't override the choice.
    const finish = (value) => {
      resolve(value);
      dialog.close();
    };
    const go = el("button", "primary", "Continue");
    go.type = "button";
    go.addEventListener("click", () => {
      const text = message.value.trim();
      // Every email's choice is saved, even "everyone, no message", so it replaces any earlier choice for the same
      // email that the script hasn't used yet (such as "Don't send" from a change that ended up emailing nobody).
      finish(shown.map((group) => {
        const skip = boxes.filter((item) => item.group === group && !item.box.checked).map((item) => item.person.email);
        // Only reworded emails are saved, as the new paragraph for that person.
        const bodies = boxes.filter((item) => item.group === group && item.text && item.box.checked && item.text.value.trim() && item.text.value.trim() !== item.person.email_text.body)
          .map((item) => ({ email: item.person.email, text: item.text.value.trim() }));
        return { kind: group.kind, ref: group.ref, skip, none: noneBox.checked || skip.length === group.recipients.length, message: text, ...(bodies.length ? { bodies } : {}) };
      }));
    });
    const back = el("button", "secondary", "Go back");
    back.type = "button";
    back.addEventListener("click", () => finish(null));
    dialog.onclose = () => resolve(null);
    actions.replaceChildren(go, back);
    dialog.showModal();
  });
}

// Shows the pop-up, then saves what was chosen. Going back stops the action with "Nothing was changed." Only lab
// managers get the pop-up: anyone else's actions email the lab managers just as their own settings say.
async function confirmEmails(title, groups) {
  if (!isReviewer()) return;
  const choices = await askEmails(title, groups);
  if (!choices) {
    const stop = new Error("Nothing was changed.");
    stop.calledOff = true;
    throw stop;
  }
  for (const choice of choices) {
    await Store.saveEmailChoice(emailChoiceId(choice.kind, choice.ref), {
      ...choice,
      by: me.email,
      byName: me.name,
      createdAt: new Date().toISOString(),
    });
  }
}

const STAFF_EMAILS_OFF = "Staff emails are switched off while the system is being set up, so nothing will actually be sent to them yet.";

// What each staff member is doing on a visit, so a change can be told apart from no change.
// An email's text without its bold (**) and highlight (==) marks, for reading and editing in the pop-up.
function plainEmailText(text) {
  return text.replace(/\*\*|==/g, "");
}

// The staff a change to a visit or its staffing emails: anyone whose roles or times change, is added or is taken off.
// Each comes with the paragraph their email will have (worded as the Apps Script words it), which the lab manager can
// change in the pop-up. `cancelled` is for the whole visit being cancelled, rather than just its staffing removed.
function staffGroup(iso, key, before, after, { cancelled = false } = {}) {
  const today = dateToIso(startOfDay(new Date()));
  if (iso < today) return { kind: "staff", ref: key, label: "Staff", recipients: [] };
  const count = visitsOn(iso).length;
  const entry = (side) => (side.appointment && side.doc ? { [key]: visitStaffEntry({ ...side.appointment, date: iso }, side.doc, count) } : {});
  const changes = staffChanges(entry(before), entry(after), today, () => !cancelled);
  return {
    kind: "staff",
    ref: key,
    label: "Staff on this visit",
    recipients: Object.entries(changes).map(([email, theirs]) => ({
      email,
      name: nameFor(email),
      email_text: { greeting: `Hi ${nameFor(email)},`, body: theirs.map((change) => plainEmailText(staffChangeText(change, formatIsoWithDay))).join("\n\n") },
    })),
    off: EMAIL_SWITCHES.staff ? "" : STAFF_EMAILS_OFF,
  };
}

// Lab managers hear about a cancelled booking, or a cancelled visit that was booked or staffed, if it's upcoming.
function cancellationGroup(iso, appointment, type) {
  const upcoming = iso >= dateToIso(startOfDay(new Date()));
  const watched = appointment.booking || staffingFor(appointment);
  const owner = type === "rebooking" ? appointment.bookedBy : null;
  return {
    kind: "cancellations",
    ref: `${visitKey(appointment)}:${type}`,
    label: "Lab managers",
    recipients: upcoming && watched ? reviewersFor("cancellations", owner) : [],
  };
}

// --- Staffing a visit ---

// With mobilePhlebotomy, mobile phlebotomy is booked and no one from the lab does phlebotomy.
function emptyLab() {
  return { dryLab: null, phlebotomy: null, phlebotomyAt: null, wetLab: null, wetLabStart: null, mobilePhlebotomy: false };
}

function labFromOption(option) {
  if (!option) return emptyLab();
  return { dryLab: option.dryLab, phlebotomy: option.phlebotomy, phlebotomyAt: option.phlebotomyAt, wetLab: option.wetLab, wetLabStart: option.wetLabStart, mobilePhlebotomy: false };
}

function scanFromOption(option) {
  return option ? { lead: option.lead, support: option.support, wanding: option.wanding } : { lead: null, support: null, wanding: null };
}

// Asks a yes-or-no question over whatever dialog is open. Resolves true to go ahead.
function askToProceed(title, text, yes) {
  const dialog = document.getElementById("email-dialog");
  document.getElementById("email-dialog-title").textContent = title;
  document.getElementById("email-dialog-body").replaceChildren(el("p", "", text));
  return new Promise((resolve) => {
    const finish = (value) => {
      resolve(value);
      dialog.close();
    };
    const go = el("button", "primary", yes);
    go.type = "button";
    go.addEventListener("click", () => finish(true));
    const back = el("button", "secondary", "Go back");
    back.type = "button";
    back.addEventListener("click", () => finish(false));
    dialog.onclose = () => resolve(false);
    document.getElementById("email-dialog-actions").replaceChildren(go, back);
    dialog.showModal();
  });
}

// Asks for a reason that has to be filled in. Resolves with it, or null for going back.
function askReason(title, text) {
  const dialog = document.getElementById("email-dialog");
  const box = noteBox("", "For example: the participant had a scheduling conflict.");
  box.required = true;
  const error = el("p", "status error");
  error.hidden = true;
  document.getElementById("email-dialog-title").textContent = title;
  document.getElementById("email-dialog-body").replaceChildren(el("p", "", text), labeled("Reason (required)", box),
    el("p", "muted", "Don't include anything that identifies the participant."), error);
  return new Promise((resolve) => {
    // Resolved once the close event has fired, since the email pop-up that follows reuses this dialog and would
    // otherwise catch that event as its own "go back".
    const finish = (value) => {
      dialog.onclose = () => resolve(value);
      dialog.close();
    };
    const go = el("button", "primary", "Cancel booking");
    go.type = "button";
    go.addEventListener("click", () => {
      if (!box.value.trim()) {
        error.textContent = "Please give a reason.";
        error.hidden = false;
        box.focus();
        return;
      }
      finish(box.value.trim());
    });
    const back = el("button", "secondary", "Go back");
    back.type = "button";
    back.addEventListener("click", () => finish(null));
    dialog.onclose = () => resolve(null);
    document.getElementById("email-dialog-actions").replaceChildren(go, back);
    dialog.showModal();
    box.focus();
  });
}

// Asks which of a few choices to go with, as [value, button text] pairs. Resolves with the value, or null for none.
function askChoice(title, text, choices) {
  const dialog = document.getElementById("email-dialog");
  document.getElementById("email-dialog-title").textContent = title;
  document.getElementById("email-dialog-body").replaceChildren(el("p", "", text));
  return new Promise((resolve) => {
    const finish = (value) => {
      resolve(value);
      dialog.close();
    };
    const buttons = choices.map(([value, label], index) => {
      const button = el("button", index === 0 ? "primary" : "secondary", label);
      button.type = "button";
      button.addEventListener("click", () => finish(value));
      return button;
    });
    const back = el("button", "secondary", "Go back");
    back.type = "button";
    back.addEventListener("click", () => finish(null));
    dialog.onclose = () => resolve(null);
    document.getElementById("email-dialog-actions").replaceChildren(...buttons, back);
    dialog.showModal();
  });
}

// Each role in the staffing window: its emoji and name.
const STAFF_ROLES = {
  dryLab: { emoji: "📝", label: "Dry Lab" },
  phlebotomy: { emoji: "🩸", label: "Phlebotomy" },
  wetLab: { emoji: "🧪", label: "Wet Lab" },
  lead: { emoji: "🧠", label: "Lead scanner" },
  support: { emoji: "🧠", label: "Second scanner" },
  wanding: { emoji: "🧲", label: "Wanding/Taping" },
  managers: { emoji: "👩‍💻", label: "Lab manager" },
};

// How many other visits someone is staffed on in this visit's week, in any role (see staffingCounts).
function countText(count) {
  return `${count} other ${count === 1 ? "visit" : "visits"} this week`;
}

// Every visit in the week (Monday to Sunday) of the one being staffed, with who's on each, and how many visits each
// person has that week. The visit being staffed shows what's picked so far. Opens over the staffing window.
function openWeekStaffingDialog(iso, key, draft) {
  const { from, to } = weekOf(iso);
  const picked = { ...draft, scan: draft.scan && { ...draft.scan, wanding: draft.wandingRequired ? draft.scan.wanding : null } };
  const docFor = (appointment) => (visitKey(appointment) === key ? picked : staffingFor(appointment));
  const nodes = [];
  const weekDocs = [];
  for (let day = from; day <= to; day = shiftIso(day, 1)) {
    const visits = visitsOn(day);
    const weekend = [0, 6].includes(isoWeekday(day));
    if (!visits.length && weekend) continue;
    const section = el("div", "week-day");
    section.append(el("h3", "", formatIsoWithDay(day)));
    if (!visits.length) section.append(el("p", "muted", "No visits."));
    visits.forEach((appointment, index) => {
      const doc = docFor(appointment);
      const mine = visitKey(appointment) === key;
      if (doc) weekDocs.push({ ...doc, date: day, visitKey: visitKey(appointment) });
      const item = el("div", `week-visit${mine ? " current" : ""}`);
      const status = { open: "Open", booked: "Booked", confirmed: "Confirmed" }[visitStatus(appointment)];
      item.append(el("strong", "", `${visits.length > 1 ? `Visit ${index + 1}: ` : ""}${visitTimesText(appointment)}${visitPartsLabel(appointment) ? ` · ${visitPartsLabel(appointment)}` : ""}`),
        el("span", "muted", ` · ${appointment.booking === "rebooking" ? "Booking cancelled" : status}${mine ? " · this visit, as picked so far" : ""}`));
      const lab = (doc && doc.lab) || {};
      const scan = (doc && doc.scan) || {};
      const lines = [
        ["dryLab", lab.dryLab], ["phlebotomy", lab.mobilePhlebotomy ? "Mobile phlebotomy" : lab.phlebotomy], ["wetLab", lab.wetLab],
        ["lead", scan.lead], ["support", scan.support], ["wanding", scan.wanding],
        ["managers", ((doc && doc.managers) || []).filter(Boolean).map(nameFor).join(", ")],
      ].filter(([, who]) => who).map(([role, who]) => `${STAFF_ROLES[role].emoji} ${STAFF_ROLES[role].label}: ${role === "managers" || who === "Mobile phlebotomy" ? who : nameFor(who)}`);
      item.append(el("div", lines.length ? "week-roles" : "week-roles muted", lines.join(" · ") || "Not staffed yet."));
      section.append(item);
    });
    nodes.push(section);
  }
  const totals = [...staffingCounts(weekDocs, iso, "").total].sort((a, b) => b[1] - a[1] || nameFor(a[0]).localeCompare(nameFor(b[0])));
  const summary = el("div", "week-day");
  summary.append(el("h3", "", "Visits Each Person Is Staffed On This Week"));
  summary.append(el("p", totals.length ? "" : "muted", totals.map(([email, count]) => `${nameFor(email)}: ${count}`).join(" · ") || "Nobody is staffed this week yet."));
  nodes.push(summary);

  const dialog = document.getElementById("email-dialog");
  document.getElementById("email-dialog-title").textContent = `Staffing for the Week of ${formatIso(from)}`;
  document.getElementById("email-dialog-body").replaceChildren(...nodes);
  const back = el("button", "primary", "Back to staffing");
  back.type = "button";
  back.addEventListener("click", () => dialog.close());
  dialog.onclose = null;
  document.getElementById("email-dialog-actions").replaceChildren(back);
  dialog.showModal();
}

// Everyone with the training for a role can be picked, free or not. People with a conflict are shown in red with what
// it is, and picking them asks first. ⭐ marks the one suggested person for each role.
function openStaffingDialog(iso, appointment) {
  const key = visitKey(appointment);
  const saved = staffingFor(appointment);
  const data = staffingData();
  const counts = staffingCounts(staffing, iso, key);
  const people = candidatesOn(iso, data, () => true);
  const byEmail = new Map(people.map((person) => [person.email, person]));
  const nameOf = (email) => (byEmail.get(email) || { name: email }).name;
  const window = visitWindow(appointment);
  const needs = labNeeds(appointment.lab);
  const offHours = appointment.scan ? isOffHours(iso, appointment.scan.start, appointment.scan.end) : false;
  const best = {
    lab: appointment.lab ? labOptions(iso, appointment.lab, data, counts, 1)[0] : null,
    scan: appointment.scan ? scanOptions(iso, appointment.scan, data, counts, 1)[0] : null,
    managers: managerOptions(iso, appointment, data, counts, 1)[0],
  };
  const suggested = {
    dryLab: best.lab && best.lab.dryLab, phlebotomy: best.lab && best.lab.phlebotomy, wetLab: best.lab && best.lab.wetLab,
    lead: best.scan && best.scan.lead, support: best.scan && best.scan.support, wanding: best.scan && best.scan.wanding,
    managers: best.managers ? best.managers.managers : [],
  };
  const draft = {
    lab: appointment.lab ? { ...(saved && saved.lab ? saved.lab : labFromOption(best.lab)) } : null,
    scan: appointment.scan ? { ...(saved && saved.scan ? saved.scan : scanFromOption(best.scan)) } : null,
    managers: saved ? [...(saved.managers || [])] : [...suggested.managers],
    wandingRequired: !appointment.scan || appointment.scan.wandingRequired !== false,
    labNote: appointment.labNote || "",
    scanNote: appointment.scanNote || "",
  };
  if (draft.lab && !draft.lab.phlebotomyAt && needs.phlebotomy) draft.lab.phlebotomyAt = appointment.lab.start;
  if (draft.lab && !draft.lab.wetLabStart) draft.lab.wetLabStart = minutesToTime(wetLabAnchor(appointment.lab, toMinutes(draft.lab.phlebotomyAt || appointment.lab.start)) + PHLEBOTOMY_MINUTES);

  const has = (skill) => (person) => person.skills.includes(skill);
  const eligible = {
    dryLab: has("Dry Lab"),
    phlebotomy: (person) => phlebotomyLevel(person) >= 0,
    wetLab: has("Wet Lab"),
    lead: (person) => canLeadScan(person, offHours),
    support: isScanner,
    wanding: has("Wanding/Taping"),
    managers: actsAsLabManager,
  };
  // When each role is needed, in minutes, for checking conflicts.
  const timesFor = (role) => {
    if (role === "dryLab") return [toMinutes(appointment.lab.start), toMinutes(appointment.lab.end)];
    if (role === "phlebotomy") {
      const at = toMinutes(draft.lab.phlebotomyAt || appointment.lab.start);
      return [at, at + PHLEBOTOMY_MINUTES];
    }
    if (role === "wetLab") {
      const start = toMinutes(draft.lab.wetLabStart);
      return [start, start + WET_LAB_MINUTES];
    }
    if (role === "managers") return [window.start, window.end];
    return [toMinutes(appointment.scan.start), toMinutes(appointment.scan.end)];
  };
  const levelTag = (person) => (phlebotomyLevel(person) >= 0 ? ` (${PHLEBOTOMY_TAGS[phlebotomyLevel(person)]})` : "");

  // Changing who does phlebotomy or Wet Lab works out the best timing for the new pair, when there is one. With mobile
  // phlebotomy, or a lab portion without phlebotomy, only Wet Lab's own time matters.
  const retime = () => {
    const ownPhlebotomist = needs.phlebotomy && !draft.lab.mobilePhlebotomy;
    const phlebotomist = ownPhlebotomist ? byEmail.get(draft.lab.phlebotomy) : null;
    const wetLabber = byEmail.get(draft.lab.wetLab);
    if (!wetLabber || (ownPhlebotomist && !phlebotomist)) return;
    const timing = labTiming(appointment.lab, phlebotomist, wetLabber);
    if (timing) {
      draft.lab.phlebotomyAt = needs.phlebotomy ? minutesToTime(timing.phlebotomyAt) : null;
      draft.lab.wetLabStart = minutesToTime(timing.wetStart);
    }
  };

  // The day for each person on the team being picked (or, ticked, everyone trained for a role this visit needs): when
  // they can't be in the lab, their other visits that day, and their roles on this one, against the visit's times.
  let showEveryone = false;
  const teamSchedules = () => {
    const section = el("div", "staff-section");
    section.append(el("h3", "", "Team's Schedules That Day"));
    const visitStaff = { ...draft, scan: draft.scan && { ...draft.scan, wanding: draft.wandingRequired ? draft.scan.wanding : null } };
    const roles = staffRoles(appointment, visitStaff);
    const team = [...new Set(roles.map((role) => role.email))];
    const roleNeeded = (role) => (role === "dryLab" ? draft.lab && needs.dryLab
      : role === "phlebotomy" ? draft.lab && needs.phlebotomy && !draft.lab.mobilePhlebotomy
        : role === "wetLab" ? Boolean(draft.lab)
          : role === "wanding" ? draft.scan && draft.wandingRequired
            : role === "managers" ? true : Boolean(draft.scan));
    const others = showEveryone
      ? people.filter((person) => !team.includes(person.email) && Object.keys(eligible).some((role) => roleNeeded(role) && eligible[role](person)))
        .sort((a, b) => a.name.localeCompare(b.name)).map((person) => person.email)
      : [];
    const toggle = el("input");
    toggle.type = "checkbox";
    toggle.checked = showEveryone;
    toggle.addEventListener("change", () => {
      showEveryone = toggle.checked;
      render();
    });
    const toggleLabel = el("label", "check-field");
    toggleLabel.append(toggle, "Also show everyone else trained for this visit");
    section.append(toggleLabel);
    if (!team.length && !others.length) {
      section.append(el("p", "muted", "Pick someone above to see their day here."));
      return section;
    }

    const from = Math.min(8 * 60, Math.floor(window.start / 60) * 60);
    const to = Math.max(17 * 60, Math.ceil(window.end / 60) * 60);
    const place = (node, start, end) => {
      const left = Math.max(start, from);
      const right = Math.min(end, to);
      node.style.left = `${((left - from) / (to - from)) * 100}%`;
      node.style.width = `${(Math.max(right - left, 0) / (to - from)) * 100}%`;
      return node;
    };
    const otherVisits = visitsOn(iso).filter((visit) => visitKey(visit) !== key)
      .map((visit) => ({ visit, doc: staffingFor(visit) })).filter(({ doc }) => doc);
    const grid = el("div", "day-grid");
    const hours = el("div", "day-hours");
    for (let hour = from; hour < to; hour += 60) {
      hours.append(place(el("span", "", clockTime(hour).replace(":00", "")), hour, hour + 60));
    }
    grid.append(el("div", ""), hours);
    const row = (email, faded) => {
      const mine = roles.filter((role) => role.email === email);
      const label = el("div", `day-name${faded ? " muted" : ""}`, nameOf(email));
      if (mine.length) label.title = mine.map((role) => role.role).join(", ");
      const track = el("div", `day-track${faded ? " faded" : ""}`);
      track.append(place(el("div", "day-visit"), window.start, window.end));
      const busy = (start, end, text, kind = "busy") => {
        const band = place(el("div", `day-${kind}`), start, end);
        band.title = `${text}, ${clockTime(start)} – ${clockTime(end)}`;
        band.append(el("span", "", text));
        track.append(band);
      };
      for (const block of data.availability.filter((item) => blockOverlaps(item, email, iso, 0, 24 * 60, data))) {
        busy(toMinutes(block.start), toMinutes(block.end), block.type === "class" ? "Class" : block.note || "Conflict");
      }
      for (const request of data.timeOff.filter((item) => timeOffOverlaps(item, email, iso, 0, 24 * 60))) {
        const text = `Time off${request.status === "pending" ? " (pending)" : ""}`;
        if (request.start) busy(toMinutes(request.start), toMinutes(request.end), text);
        else busy(from, to, `Out of office${request.status === "pending" ? " (pending)" : ""}`);
      }
      for (const { visit, doc } of otherVisits) {
        for (const role of staffRoles(visit, doc).filter((item) => item.email === email)) busy(role.from, role.to, `Other visit: ${role.role}`, "other");
      }
      for (const role of mine) busy(role.from, role.to, role.role, "role");
      grid.append(label, track);
    };
    for (const email of team) row(email, false);
    for (const email of others) row(email, true);
    section.append(grid);
    const legend = el("div", "day-legend");
    for (const [kind, text] of [["role", "This visit"], ["busy", "Can't be in the lab"], ["other", "Another visit"], ["visit", "Visit's times"]]) {
      const item = el("span", "");
      item.append(el("i", `day-key day-${kind}`), text);
      legend.append(item);
    }
    section.append(legend);
    return section;
  };

  let openRole = null;
  // A drop-down for one role (or, for lab managers, several people). Each person shows their count for this kind of
  // role; a conflict is shown in red underneath, and choosing someone with one asks first.
  const picker = (role, chosen, choose) => {
    const { emoji, label } = STAFF_ROLES[role];
    const multiple = role === "managers";
    const picked = multiple ? chosen : [chosen].filter(Boolean);
    const [from, to] = timesFor(role);
    const conflictsOf = (person) => conflictsDuring(person.email, iso, from, to, data);
    const isSuggested = (person) => (multiple ? suggested.managers.includes(person.email) : suggested[role] === person.email);
    const list = people.filter(eligible[role])
      .sort((a, b) => Number(isSuggested(b)) - Number(isSuggested(a)) || conflictsOf(a).length - conflictsOf(b).length || a.name.localeCompare(b.name));
    const node = el("div", `staff-pick${openRole === role ? " open" : ""}`);
    node.append(el("div", "staff-pick-label", `${emoji} ${label}${multiple ? "s" : ""}`));
    const button = el("button", "staff-pick-button");
    button.type = "button";
    button.setAttribute("aria-expanded", String(openRole === role));
    const shownNames = picked.map((email) => {
      const person = byEmail.get(email);
      return `${nameOf(email)}${role === "phlebotomy" && person ? levelTag(person) : ""}${person && conflictsOf(person).length ? " ⚠️" : ""}`;
    });
    button.append(el("span", picked.length ? "" : "muted", shownNames.join(", ") || (multiple ? "Choose lab managers" : "Choose someone")), el("span", "staff-pick-caret", "▾"));
    if (picked.some((email) => byEmail.get(email) && conflictsOf(byEmail.get(email)).length)) button.classList.add("has-conflict");
    button.addEventListener("click", () => {
      openRole = openRole === role ? null : role;
      render();
    });
    node.append(button);
    if (openRole === role) {
      const options = el("div", "staff-pick-list");
      options.setAttribute("role", "listbox");
      if (!list.length) options.append(el("p", "muted", "No one on the lab list has this training."));
      for (const person of list) {
        const conflicts = conflictsOf(person);
        const selected = picked.includes(person.email);
        const option = el("button", `staff-pick-option${conflicts.length ? " has-conflict" : ""}${selected ? " selected" : ""}`);
        option.type = "button";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(selected));
        const line = el("div", "staff-pick-line");
        line.append(
          el("span", "staff-pick-name", `${multiple ? (selected ? "☑ " : "☐ ") : (selected ? "✓ " : "")}${person.name}${role === "phlebotomy" ? levelTag(person) : ""}${isSuggested(person) ? " ⭐" : ""}`),
          el("span", "staff-pick-count", countText(countOf(counts, "total", person.email))),
        );
        option.append(line);
        if (isSuggested(person)) option.append(el("div", "staff-pick-note", multiple && suggested.managers.length > 1 ? "Suggested for staffing (handing off)" : "Suggested for staffing"));
        for (const conflict of conflicts) option.append(el("div", "staff-pick-conflict", conflict));
        option.addEventListener("click", async () => {
          if (conflicts.length && !selected) {
            const proceed = await askToProceed("Conflict", `${person.name} is marked as having a conflict then: ${conflicts.join("; ")}. Schedule them anyway?`, "Schedule anyway");
            if (!proceed) return;
          }
          if (multiple) {
            choose(selected ? picked.filter((email) => email !== person.email) : [...picked, person.email].slice(0, 3));
          } else {
            choose(person.email);
            openRole = null;
          }
          render();
        });
        options.append(option);
      }
      if (!multiple && picked.length) {
        const clear = el("button", "link-button staff-pick-clear", "Clear");
        clear.type = "button";
        clear.addEventListener("click", () => {
          choose(null);
          openRole = null;
          render();
        });
        options.append(clear);
      }
      node.append(options);
    }
    return node;
  };

  const weekButton = el("button", "link-button", "View rest of week's staffing");
  weekButton.type = "button";
  weekButton.addEventListener("click", () => openWeekStaffingDialog(iso, key, draft));

  const render = () => {
    const body = [
      el("p", "muted", `${formatIsoWithDay(iso)} · Visit ${visitTimesText(appointment)} · ${partsText(appointment)}${visitPartsLabel(appointment) ? ` · ${visitPartsLabel(appointment)}` : ""}`),
      el("p", "muted", "⭐ is the suggested person for each role. Anyone trained for a role can be chosen; ⚠️ and red indicate a schedule conflict."),
      weekButton,
      teamSchedules(),
    ];
    if (draft.lab) {
      const section = el("div", "staff-section");
      section.append(el("h3", "", `Lab, ${formatTime(appointment.lab.start)} – ${formatTime(appointment.lab.end)}`), ...unusualNotice(appointment, "lab"));
      const grid = el("div", "staff-picks");
      if (needs.dryLab) grid.append(picker("dryLab", draft.lab.dryLab, (email) => { draft.lab.dryLab = email; }));
      if (needs.phlebotomy && !draft.lab.mobilePhlebotomy) grid.append(picker("phlebotomy", draft.lab.phlebotomy, (email) => { draft.lab.phlebotomy = email; retime(); }));
      grid.append(picker("wetLab", draft.lab.wetLab, (email) => { draft.lab.wetLab = email; retime(); }));
      section.append(grid);
      // Mobile phlebotomy takes the place of a phlebotomist from the lab.
      if (needs.phlebotomy) {
        const mobile = el("input");
        mobile.type = "checkbox";
        mobile.checked = Boolean(draft.lab.mobilePhlebotomy);
        mobile.addEventListener("change", () => {
          draft.lab.mobilePhlebotomy = mobile.checked;
          if (mobile.checked) draft.lab.phlebotomy = null;
          if (!draft.lab.phlebotomyAt) draft.lab.phlebotomyAt = appointment.lab.start;
          retime();
          render();
        });
        const label = el("label", "check-field");
        label.append(mobile, "🩸 Mobile Phlebotomy is booked");
        section.append(label);
      }
      const wet = toMinutes(draft.lab.wetLabStart);
      const wetText = `🧪 Wet Lab ${clockTime(wet)} – ${clockTime(wet + WET_LAB_MINUTES)}`;
      if (needs.phlebotomy && draft.lab.phlebotomyAt) {
        const at = toMinutes(draft.lab.phlebotomyAt);
        section.append(el("p", "muted", `🩸 ${draft.lab.mobilePhlebotomy ? "Mobile phlebotomy" : "Phlebotomy"} ${clockTime(at)} – ${clockTime(at + PHLEBOTOMY_MINUTES)} · ${wetText}`));
      } else {
        section.append(el("p", "muted", wetText));
      }
      body.push(section);
    }
    if (draft.scan) {
      const section = el("div", "staff-section");
      section.append(el("h3", "", `Scan, ${formatTime(appointment.scan.start)} – ${formatTime(appointment.scan.end)}`), ...unusualNotice(appointment, "scan"));
      const grid = el("div", "staff-picks");
      grid.append(
        picker("lead", draft.scan.lead, (email) => { draft.scan.lead = email; }),
        picker("support", draft.scan.support, (email) => { draft.scan.support = email; }),
      );
      if (draft.wandingRequired) grid.append(picker("wanding", draft.scan.wanding, (email) => { draft.scan.wanding = email; }));
      section.append(grid);
      // Unticking means no one needs to be staffed for wanding/taping.
      const wanding = el("input");
      wanding.type = "checkbox";
      wanding.checked = draft.wandingRequired;
      wanding.addEventListener("change", () => {
        draft.wandingRequired = wanding.checked;
        if (!wanding.checked) draft.scan.wanding = null;
        render();
      });
      const wandingLabel = el("label", "check-field");
      wandingLabel.append(wanding, "🧲 Wanding/taping needed");
      section.append(wandingLabel);
      body.push(section);
    }
    const managerSection = el("div", "staff-section");
    managerSection.append(el("h3", "", `👩‍💻 Lab Manager, ${clockTime(window.start)} – ${clockTime(window.end)}`));
    managerSection.append(el("p", "muted", "Pick one, or more than one if they're handing off."));
    managerSection.append(picker("managers", draft.managers, (emails) => { draft.managers = emails; }));
    body.push(managerSection);

    // Notes go at the top of the staff's calendar events. They're kept as they're typed, so redrawing keeps them.
    const notesSection = el("div", "staff-section");
    notesSection.append(el("h3", "", "Notes for Staff"), ...bookerNoteLine(appointment, (key) => {
      draft[key] = draft[key].trim() ? `${draft[key].trim()} ${appointment.bookerNote}` : appointment.bookerNote;
      render();
    }));
    for (const [part, key, label] of [["lab", "labNote", "Note for the lab staff"], ["scan", "scanNote", "Note for the scan staff"]]) {
      if (!appointment[part]) continue;
      const box = noteBox(draft[key], "Optional. Shown first on their calendar event.");
      box.addEventListener("input", () => { draft[key] = box.value; });
      notesSection.append(labeled(label, box));
    }
    body.push(notesSection);

    const staffedVisit = appointment.scan ? { ...appointment, scan: { ...appointment.scan, wandingRequired: draft.wandingRequired } } : appointment;
    const check = checkAssignment(iso, staffedVisit, draft, data);
    if (check.issues.length) {
      const issues = el("div", "slot-issues");
      issues.append(el("strong", "", "This staffing has problems:"));
      for (const issue of check.issues) issues.append(el("div", "", issue));
      body.push(issues);
    } else {
      body.push(el("p", "slot-ok", "Everyone is cleared and free for their role."));
    }
    for (const warning of check.warnings) body.push(el("p", "notice", warning));
    body.push(visitAvailability(iso, appointment, false));

    const actions = [
      dialogButton(check.issues.length ? "Approve anyway" : "Approve staffing", "primary", async () => {
        const doc = {
          date: iso,
          visitKey: key,
          lab: draft.lab,
          scan: draft.scan && { ...draft.scan, wanding: draft.wandingRequired ? draft.scan.wanding : null },
          managers: draft.managers.filter(Boolean),
          approvedBy: me.email,
          approvedAt: new Date().toISOString(),
        };
        await confirmEmails("Approve Staffing", [staffGroup(iso, key, { appointment, doc: saved }, { appointment: staffedVisit, doc })]);
        // The visit keeps whether wanding/taping is needed, and the notes for its staff.
        const visitChanges = { labNote: draft.labNote.trim(), scanNote: draft.scanNote.trim(), ...(appointment.scan ? { scan: staffedVisit.scan } : {}) };
        const before = { labNote: appointment.labNote || "", scanNote: appointment.scanNote || "", ...(appointment.scan ? { scan: appointment.scan } : {}) };
        if (JSON.stringify(visitChanges) !== JSON.stringify(before)) await Store.saveAppointment(appointment, appointmentData(appointment, visitChanges));
        await Store.saveStaffing(key, doc);
        pingSync();
        await refresh();
        return "Staffing approved. It'll be on the Confirmed Visits calendar within about 10 minutes.";
      }),
      switchButton("Back to visit", "secondary", () => openLabCalendarDialog(iso, freshVisit(iso, appointment))),
    ];
    if (saved) {
      actions.push(confirmingButton("Remove staffing", "Click again to remove it", "secondary danger", async () => {
        await confirmEmails("Remove Staffing", [staffGroup(iso, key, { appointment, doc: saved }, {})]);
        await Store.deleteStaffing(key);
        pingSync();
        await refresh();
        return "Staffing removed.";
      }));
    }
    actions.push(closeButton());
    // Picking someone redraws the window, so it stays scrolled where it was.
    const bodyEl = document.getElementById("dialog-body");
    const scroll = [dialogEl.scrollTop, bodyEl.scrollTop];
    openDialog("Staff This Visit", body, actions);
    [dialogEl.scrollTop, bodyEl.scrollTop] = scroll;
  };
  render();
}

// Reviewers can add a full visit, or one part for participants who only come in for that. They're marked booked
// unless the reviewer unticks Confirmed booking, for instance to check staffing for a time first.
function openNewVisitDialog(iso, start, end) {
  const times = timeRange(start, end);
  const choice = el("fieldset", "mode");
  choice.append(el("legend", "", "What kind of visit?"));
  const kinds = [
    ["full", "Full visit: lab portion, then scan (4 hours from the start)"],
    ...LAB_ONLY_KINDS.map((kind) => [kind.key, kind.label]),
    ["scan", "Scan only"],
  ];
  const radios = kinds.map(([value, text], index) => {
    const radio = el("input");
    radio.type = "radio";
    radio.name = "new-visit-kind";
    radio.value = value;
    radio.checked = index === 0;
    const label = el("label");
    label.append(radio, text);
    choice.append(label);
    return radio;
  });
  const confirmedBox = el("input");
  confirmedBox.type = "checkbox";
  confirmedBox.checked = true;
  const confirmedLabel = el("label", "check-field");
  confirmedLabel.append(confirmedBox, "Confirmed booking");
  const help = el("p", "muted", "For a full visit, only the start time is used: the lab portion runs 2 hours from it and the scan the 2 hours after. Change either part afterwards if needed. Each visit is separate, so cancelling one never cancels another visit on the same day.");
  openDialog("Add a Participant Visit", [el("p", "muted", formatIsoWithDay(iso)), choice, times.node, confirmedLabel, help], [
    dialogButton("Add visit", "primary", async () => {
      const kind = radios.find((radio) => radio.checked).value;
      const range = times.read();
      let lab = null;
      let scan = null;
      if (kind === "full") {
        const from = toMinutes(range.start);
        lab = { start: range.start, end: minutesToTime(from + 120) };
        scan = { start: minutesToTime(from + 120), end: minutesToTime(from + 240), wandingRequired: true };
      } else if (kind !== "scan") {
        lab = { ...range, roles: LAB_ONLY_KINDS.find((item) => item.key === kind).roles };
      } else {
        scan = { ...range, wandingRequired: true };
      }
      // A visit added on a weekday more than 60 days out, before its default visit appears, becomes that default visit, so
      // the day doesn't get a second one when the default would have been added.
      const defaultFor = iso > defaultVisitsThrough(new Date()) && appointmentsOn(iso, appointments, staffHolidays).some((item) => item.defaultFor === iso && !item.id) ? iso : null;
      await Store.saveAppointment({ id: null, defaultFor }, { date: iso, ...(defaultFor ? { defaultFor } : {}), cancelled: false, lab, scan, ...(confirmedBox.checked ? bookingFields("booked") : {}) });
      pingSync();
      await refresh();
      return confirmedBox.checked ? "Visit added and marked booked." : "Visit added. It's open for booking.";
    }),
    closeButton(),
  ]);
}

// --- Profiles and the lab directory ---
// Phone numbers go in the directory, which everyone in the lab sees. Birthdays, graduation and favorites go in a
// profile only the person and the lab managers can see.

// Lab managers keep the directory's names and roles in step with the lab list, including for people added before it.
// A PI's phone number is moved out of the directory into directoryPrivate, where RAs can't read it, and back if
// they stop being listed as PI.
async function syncDirectory() {
  let changed = false;
  for (const member of members.filter((item) => item.title === "PI" && item.role !== "pi" && item.email !== me.email)) {
    await Store.saveMember(member.email, memberData(member, { role: "pi", labManagement: false }));
    member.role = "pi";
    member.labManagement = false;
  }
  for (const member of members) {
    const entry = directory.find((item) => item.email === member.email);
    const title = titleOf(member);
    if (!entry || entry.name !== member.name || entry.title !== title) {
      await Store.saveDirectory(member.email, { name: member.name, title });
      changed = true;
    }
    const kept = privatePhones.find((item) => item.email === member.email);
    if (title === "PI" && entry && entry.phone) {
      await Store.savePrivatePhone(member.email, entry.phone);
      await Store.clearDirectoryPhone(member.email);
      changed = true;
    } else if (title !== "PI" && kept) {
      await Store.saveDirectory(member.email, { phone: kept.phone });
      await Store.deletePrivatePhone(member.email);
      changed = true;
    }
  }
  return changed;
}

function myDirectoryEntry() {
  return directory.find((item) => item.email === me.email) || null;
}

function myLastName() {
  const entry = myDirectoryEntry();
  return entry ? entry.lastName || "" : "";
}

// US numbers read as (000) 000-0000, however they were typed. Anything else is shown as typed.
function formatPhone(phone) {
  const digits = String(phone).replace(/\D/g, "");
  const local = digits.length === 11 && digits[0] === "1" ? digits.slice(1) : digits;
  return local.length === 10 ? `(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}` : phone;
}

function phoneOf(email) {
  const entry = directory.find((item) => item.email === email);
  const kept = privatePhones.find((item) => item.email === email);
  return (entry && entry.phone) || (kept && kept.phone) || "";
}

function setProfileStatus(text, isError) {
  const status = document.getElementById("profile-status");
  status.textContent = text;
  status.classList.toggle("error", Boolean(isError));
}

function formatGraduation(graduation) {
  if (!graduation || graduation === "n/a") return "N/A";
  const [year, month] = graduation.split("-").map(Number);
  return `${MONTH_NAMES[month - 1]} ${year}`;
}

function formatBirthday(birthday) {
  const [month, day] = birthdayMonthDay(birthday).split("-").map(Number);
  return `${MONTH_NAMES[month - 1].slice(0, 3)} ${day}`;
}

// Days in a month, counting Feb 29 so it can be someone's birthday.
function daysInMonth(month) {
  return new Date(2024, month, 0).getDate();
}

function optionOf(value, text) {
  const node = el("option", "", text);
  node.value = value;
  return node;
}

function fillBirthDays(selectedDay) {
  const month = Number(document.getElementById("profile-birth-month").value) || 1;
  const daySelect = document.getElementById("profile-birth-day");
  daySelect.replaceChildren(...Array.from({ length: daysInMonth(month) }, (_, index) => optionOf(String(index + 1).padStart(2, "0"), String(index + 1))));
  daySelect.value = selectedDay && Number(selectedDay) <= daysInMonth(month) ? selectedDay : "01";
}

function fillProfileForm() {
  // Only the PI is told their phone number is kept from RAs.
  document.getElementById("profile-privacy").textContent = `Some of this information will be displayed in the lab-wide directory${isPi() ? ", except that RAs don't see your phone number" : ""}.`;
  const monthSelect = document.getElementById("profile-grad-month");
  const yearSelect = document.getElementById("profile-grad-year");
  monthSelect.replaceChildren(optionOf("n/a", "N/A, not a student"), ...MONTH_NAMES.map((name, index) => optionOf(String(index + 1).padStart(2, "0"), name)));
  const thisYear = new Date().getFullYear();
  const graduation = myProfile ? myProfile.graduation : "";
  const years = Array.from({ length: 9 }, (_, index) => String(thisYear + index));
  if (graduation && graduation !== "n/a" && !years.includes(graduation.slice(0, 4))) years.unshift(graduation.slice(0, 4));
  yearSelect.replaceChildren(...years.map((year) => optionOf(year, year)));
  monthSelect.value = graduation && graduation !== "n/a" ? graduation.slice(5) : "n/a";
  yearSelect.value = graduation && graduation !== "n/a" ? graduation.slice(0, 4) : String(thisYear);
  yearSelect.disabled = monthSelect.value === "n/a";
  monthSelect.onchange = () => {
    yearSelect.disabled = monthSelect.value === "n/a";
  };
  const birthMonth = document.getElementById("profile-birth-month");
  const birthday = myProfile ? birthdayMonthDay(myProfile.birthday) : "";
  birthMonth.replaceChildren(optionOf("", "Month"), ...MONTH_NAMES.map((name, index) => optionOf(String(index + 1).padStart(2, "0"), name)));
  birthMonth.value = birthday ? birthday.slice(0, 2) : "";
  fillBirthDays(birthday ? birthday.slice(3) : "");
  birthMonth.onchange = () => fillBirthDays(document.getElementById("profile-birth-day").value);
  document.getElementById("profile-first-name").value = me.name;
  document.getElementById("profile-last-name").value = myLastName();
  document.getElementById("profile-phone").value = phoneOf(me.email);
  document.getElementById("profile-dietary").value = myProfile ? myProfile.dietary : "";
  document.getElementById("profile-color").value = myProfile ? myProfile.color : "";
  document.getElementById("profile-dessert").value = myProfile ? myProfile.dessert : "";
  setProfileStatus("");
}

function startOnboarding() {
  onboarding = true;
  document.getElementById("page-nav").hidden = true;
  document.getElementById("profile-heading").textContent = `Welcome, ${me.name}`;
  document.getElementById("profile-intro").textContent = myProfile
    ? "We've added a couple of questions to your profile. Please finish it to continue."
    : "Before you start, please fill in your profile. You can change any of it later under My Profile in the menu at the top right.";
  document.getElementById("save-profile").textContent = "Save and continue";
  showPage("profile");
}

async function saveProfileForm() {
  const value = (id) => document.getElementById(id).value.trim();
  const lastName = value("profile-last-name");
  const phone = value("profile-phone");
  const birthMonth = value("profile-birth-month");
  const birthDay = value("profile-birth-day");
  const month = value("profile-grad-month");
  const dietary = value("profile-dietary");
  const color = value("profile-color");
  const dessert = value("profile-dessert");
  if (!lastName) throw new Error("Please enter your last name.");
  if (!/^[0-9+()\-.\s]{7,30}$/.test(phone)) throw new Error("Please enter your phone number.");
  if (!/^\d{2}$/.test(birthMonth) || !/^\d{2}$/.test(birthDay) || Number(birthDay) > daysInMonth(Number(birthMonth))) {
    throw new Error("Please choose your birthday's month and day.");
  }
  if (!dietary) throw new Error('Please enter any dietary restrictions or allergies, or "None".');
  if (!color) throw new Error("Please enter your favorite color.");
  if (!dessert) throw new Error("Please enter your favorite kind of dessert.");
  const graduation = month === "n/a" ? "n/a" : `${value("profile-grad-year")}-${month}`;
  await Store.saveProfile(me.email, { birthday: `${birthMonth}-${birthDay}`, graduation, color, dessert, dietary, updatedAt: new Date().toISOString() });
  // A directory entry the lab managers already made only needs the last name and phone number; otherwise it's made
  // here. A PI's phone number goes where RAs can't see it.
  const entry = myDirectoryEntry();
  const isPi = titleOf(me) === "PI";
  const own = isPi ? { lastName } : { lastName, phone };
  await Store.saveDirectory(me.email, entry ? own : { name: me.name, title: titleOf(me), ...own });
  if (isPi) {
    await Store.savePrivatePhone(me.email, phone);
    if (entry && entry.phone) await Store.clearDirectoryPhone(me.email);
  } else if (privatePhones.some((item) => item.email === me.email)) {
    await Store.deletePrivatePhone(me.email);
  }
  const first = onboarding;
  await refresh();
  if (first) {
    onboarding = false;
    document.getElementById("page-nav").hidden = false;
    document.getElementById("profile-heading").textContent = "My Profile";
    document.getElementById("profile-intro").textContent = "Keep your details up to date.";
    document.getElementById("save-profile").textContent = "Save profile";
    showPage("calendar");
    return;
  }
  setProfileStatus("Saved your profile.");
}

// --- The lab directory ---

const DIRECTORY_TABS = [
  { key: "all", label: "Whole Lab", titles: null },
  { key: "ra", label: "RAs", titles: ["RA"] },
  { key: "phd", label: "PhD Students", titles: ["PhD Student"] },
  { key: "postdoc", label: "Post-Docs", titles: ["Post-Doc"] },
  { key: "staff", label: "Staff", titles: ["Lab Manager"] },
  { key: "pi", label: "PI", titles: ["PI"] },
];
// Most senior first, for sorting by role.
const TITLE_ORDER = ["PI", "Lab Manager", "Post-Doc", "PhD Student", "RA"];
const TITLE_CLASSES = { RA: "ra", "PhD Student": "phd", "Post-Doc": "postdoc", "Lab Manager": "manager", PI: "pi" };

function titleBadge(title) {
  return el("span", `title-badge title-${TITLE_CLASSES[title] || "ra"}`, title);
}

function personCell(person) {
  const cell = el("div", "person-cell");
  const initials = `${person.name[0] || ""}${(person.lastName || "")[0] || ""}`.toUpperCase();
  cell.append(el("span", `name-avatar title-${TITLE_CLASSES[person.title] || "ra"}`, initials || "?"), el("span", "person-cell-name", person.fullName));
  return cell;
}

function linkTo(href, text) {
  const link = el("a", "", text);
  link.href = href;
  return link;
}

// A favorite color that's a real color name (or code) gets a little swatch.
function colorCell(color) {
  const cell = el("span", "color-cell");
  const css = color.replace(/\s+/g, "").toLowerCase();
  if (typeof CSS !== "undefined" && CSS.supports && CSS.supports("color", css)) {
    const swatch = el("span", "color-swatch");
    swatch.style.background = css;
    cell.append(swatch);
  }
  cell.append(color);
  return cell;
}

// A table whose columns sort when their heading is clicked. Each column has a key, a label, a value to sort by,
// a way to show it, and optionally a width. With `fit`, long text wraps so the table fits the page.
function sortableTable(columns, rows, sort, onSort, { fit = false } = {}) {
  const column = columns.find((item) => item.key === sort.key) || columns[0];
  const sorted = [...rows].sort((a, b) => {
    const x = column.sortValue(a);
    const y = column.sortValue(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || a.fullName.localeCompare(b.fullName);
  });
  const wrapper = el("div", "table-scroll");
  const table = el("table", `data-table${fit ? " fit" : ""}`);
  const head = el("tr");
  for (const item of columns) {
    const th = el("th");
    if (item.width) th.style.width = item.width;
    const active = item.key === column.key;
    th.setAttribute("aria-sort", active ? (sort.dir === 1 ? "ascending" : "descending") : "none");
    const button = el("button", `sort-button${active ? " active" : ""}`);
    button.type = "button";
    button.append(item.label, el("span", "sort-arrow", active ? (sort.dir === 1 ? "▲" : "▼") : "↕"));
    button.addEventListener("click", () => onSort({ key: item.key, dir: active ? -sort.dir : 1 }));
    th.append(button);
    head.append(th);
  }
  const thead = el("thead");
  thead.append(head);
  const tbody = el("tbody");
  for (const row of sorted) {
    const tr = el("tr");
    for (const item of columns) {
      const td = el("td");
      td.append(item.render(row));
      tr.append(td);
    }
    tbody.append(tr);
  }
  table.append(thead, tbody);
  wrapper.append(table);
  return wrapper;
}

const byLastName = (row) => `${row.lastName || row.name} ${row.name}`.toLowerCase();
const byTitle = (row) => TITLE_ORDER.indexOf(row.title);

function directoryPeople() {
  return directory.map((entry) => ({
    ...entry,
    fullName: entry.lastName ? `${entry.name} ${entry.lastName}` : entry.name,
    phone: phoneOf(entry.email),
  }));
}

// Built from the directory, which everyone can see, rather than the member list, which only lab managers have.
function detailsRows() {
  return directory.map((entry) => ({
    ...entry,
    lastName: entry.lastName || "",
    fullName: entry.lastName ? `${entry.name} ${entry.lastName}` : entry.name,
    profile: profiles.find((item) => item.email === entry.email),
  }));
}

function directoryTable(rows) {
  // An RA can't read a PI's phone number, so that cell is just left blank rather than saying why.
  const viewerIsRa = !isReviewer() && !isGrad();
  return sortableTable([
    { key: "name", label: "Name", sortValue: byLastName, render: personCell },
    { key: "title", label: "Role", sortValue: byTitle, render: (row) => titleBadge(row.title) },
    { key: "email", label: "Email", sortValue: (row) => row.email, render: (row) => linkTo(`mailto:${row.email}`, row.email) },
    { key: "phone", label: "Phone", sortValue: (row) => row.phone || "~", render: (row) => {
      if (row.phone) return linkTo(`tel:${row.phone.replace(/[^0-9+]/g, "")}`, formatPhone(row.phone));
      return viewerIsRa && row.title === "PI" ? el("span", "") : el("span", "muted", "Not added yet");
    } },
  ], rows, directorySort, (sort) => {
    directorySort = sort;
    renderDirectory();
  });
}

// Fits the page: column widths are set and long text wraps rather than scrolling sideways.
function detailsTable(rows) {
  const missing = (row, text) => (row.profile ? text(row.profile) : el("span", "muted", "Not filled in yet"));
  const lower = (key) => (row) => (row.profile ? row.profile[key].toLowerCase() : "~");
  return sortableTable([
    { key: "name", label: "Name", width: "19%", sortValue: byLastName, render: personCell },
    { key: "title", label: "Role", width: "12%", sortValue: byTitle, render: (row) => titleBadge(row.title) },
    { key: "birthday", label: "Birthday", width: "10%", sortValue: (row) => (row.profile ? birthdayMonthDay(row.profile.birthday) : "~"), render: (row) => missing(row, (profile) => formatBirthday(profile.birthday)) },
    // Expected graduation is for lab managers only.
    ...(isReviewer() ? [{ key: "graduation", label: "Expected graduation", width: "12%", sortValue: (row) => (row.profile && row.profile.graduation !== "n/a" ? row.profile.graduation : "~"), render: (row) => missing(row, (profile) => formatGraduation(profile.graduation)) }] : []),
    { key: "color", label: "Favorite color", width: "13%", sortValue: lower("color"), render: (row) => missing(row, (profile) => colorCell(profile.color)) },
    { key: "dessert", label: "Favorite dessert", width: "14%", sortValue: lower("dessert"), render: (row) => missing(row, (profile) => profile.dessert) },
    { key: "dietary", label: "Dietary restrictions/allergies", width: "20%", sortValue: lower("dietary"), render: (row) => missing(row, (profile) => profile.dietary) },
  ], rows, detailsSort, (sort) => {
    detailsSort = sort;
    renderDirectory();
  }, { fit: true });
}

// One table at a time, with the roles as tabs like a spreadsheet's sheets. Everyone can switch to Birthdays and More
// (birthdays, favorites and dietary restrictions/allergies); lab managers also see expected graduations there.
function renderDirectory() {
  if (!me) return;
  const details = directoryView === "details";
  document.getElementById("directory-views").hidden = false;
  document.querySelector('[data-directory-view="details"]').textContent = isReviewer() ? "Birthdays, Grad Dates, and More" : "Birthdays and More";
  for (const button of document.querySelectorAll("[data-directory-view]")) {
    button.setAttribute("aria-pressed", String(button.dataset.directoryView === directoryView));
  }
  document.getElementById("directory-heading").textContent = details ? (isReviewer() ? "Lab Birthdays, Grad Dates, and More" : "Lab Birthdays and More") : "Lab Directory";
  document.getElementById("directory-intro").textContent = details
    ? (isReviewer()
      ? "Everyone's birthday, favorites and dietary restrictions/allergies, which the whole lab can see, and expected graduation, which only lab managers can see."
      : "Everyone's birthday, favorite color and dessert, and dietary restrictions/allergies. Change your own under My Profile in the menu at the top right.")
    : "Everyone in the lab, with their role, email and phone number. Change your own under My Profile in the menu at the top right.";
  const rows = details ? detailsRows() : directoryPeople();
  const tab = DIRECTORY_TABS.find((item) => item.key === directoryTab) || DIRECTORY_TABS[0];
  const shown = rows.filter((row) => !tab.titles || tab.titles.includes(row.title));
  document.getElementById("directory-list").replaceChildren(shown.length
    ? (details ? detailsTable(shown) : directoryTable(shown))
    : el("p", "muted empty-note sheet-empty", "No one in this group yet."));
  document.getElementById("directory-tabs").replaceChildren(...DIRECTORY_TABS.map((item) => {
    const button = el("button", "sheet-tab");
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(item.key === tab.key));
    button.append(item.label, el("span", "pill-count", String(rows.filter((row) => !item.titles || item.titles.includes(row.title)).length)));
    button.addEventListener("click", () => {
      directoryTab = item.key;
      renderDirectory();
    });
    return button;
  }));
}

// --- Website management ---
// Lab managers keep the USC academic calendar and staff holidays up to date here. Each list is a table of rows to
// edit, add to or remove from; saving checks every row and stores the whole list.

function setWebsiteStatus(text, isError) {
  const status = document.getElementById("website-status");
  status.textContent = text;
  status.classList.toggle("error", Boolean(isError));
}

// A table of editable rows. Columns are { key, label, type: "text" | "date" | "select", options }.
function rowsEditor(columns, rows, addLabel) {
  const wrapper = el("div", "rows-editor");
  const scroll = el("div", "table-scroll editor-scroll");
  const table = el("table", "data-table editor-table");
  const head = el("tr");
  head.append(...columns.map((column) => el("th", "editor-th", column.label)), el("th", "editor-th", ""));
  const thead = el("thead");
  thead.append(head);
  const tbody = el("tbody");
  const entries = [];
  const addRow = (row) => {
    const tr = el("tr");
    const inputs = {};
    for (const column of columns) {
      const input = el(column.type === "select" ? "select" : "input");
      if (column.type === "select") {
        for (const [value, text] of column.options) {
          const option = el("option", "", text);
          option.value = value;
          input.append(option);
        }
      } else {
        input.type = column.type;
      }
      input.value = row[column.key] || "";
      input.setAttribute("aria-label", column.label);
      inputs[column.key] = input;
      const td = el("td");
      td.append(input);
      tr.append(td);
    }
    const entry = { tr, inputs, original: row };
    const remove = el("button", "link-button danger-link", "Remove");
    remove.type = "button";
    remove.addEventListener("click", () => {
      entries.splice(entries.indexOf(entry), 1);
      tbody.replaceChildren(...entries.map((item) => item.tr));
    });
    const td = el("td");
    td.append(remove);
    tr.append(td);
    entries.push(entry);
    tbody.append(tr);
  };
  rows.forEach(addRow);
  table.append(thead, tbody);
  scroll.append(table);
  const add = el("button", "link-button", addLabel);
  add.type = "button";
  add.addEventListener("click", () => addRow({}));
  wrapper.append(scroll, add);
  return {
    node: wrapper,
    // Rows left completely empty are ignored.
    read: () => entries
      .map((entry) => ({ original: entry.original, values: Object.fromEntries(Object.entries(entry.inputs).map(([key, input]) => [key, input.value.trim()])) }))
      .filter(({ values }) => Object.values(values).some(Boolean)),
  };
}

const EVENT_KINDS = [["holiday", "Holiday"], ["break", "Break"], ["academic", "Academic date"]];
let websiteEditors = null;

function coverageLine(label, through, saved) {
  const line = el("div", "coverage-line");
  line.append(el("strong", "", label), ` goes through ${through}.`);
  line.append(el("span", "muted", saved ? ` Last saved by ${nameFor(saved.updatedBy)} on ${formatIso(String(saved.updatedAt).slice(0, 10))}.` : " Using the dates published with the site."));
  return line;
}

function renderWebsiteManagement() {
  if (!isReviewer()) return;
  const lastSemester = [...semesters].sort((a, b) => a.classesBegin.localeCompare(b.classesBegin)).pop();
  const lastHoliday = [...staffHolidays].sort((a, b) => a.to.localeCompare(b.to)).pop();
  document.getElementById("website-coverage").replaceChildren(
    coverageLine("The academic calendar", lastSemester ? `${lastSemester.name} (classes end ${formatIso(lastSemester.classesEnd)})` : "no semesters yet", calendarSettings.academic),
    coverageLine("Staff holidays", lastHoliday ? formatIso(lastHoliday.to) : "no dates yet", calendarSettings.holidays),
  );
  websiteEditors = {
    semesters: rowsEditor([
      { key: "name", label: "Semester", type: "text" },
      { key: "classesBegin", label: "Classes begin", type: "date" },
      { key: "classesEnd", label: "Classes end", type: "date" },
      { key: "finalsBegin", label: "Finals begin", type: "date" },
      { key: "finalsEnd", label: "Finals end", type: "date" },
    ], [...semesters].sort((a, b) => a.classesBegin.localeCompare(b.classesBegin)), "Add a semester"),
    events: rowsEditor([
      { key: "name", label: "Name", type: "text" },
      { key: "kind", label: "Kind", type: "select", options: EVENT_KINDS },
      { key: "from", label: "From", type: "date" },
      { key: "to", label: "To", type: "date" },
    ], [...events].sort((a, b) => a.from.localeCompare(b.from)), "Add a date"),
    holidays: rowsEditor([
      { key: "name", label: "Holiday", type: "text" },
      { key: "from", label: "From", type: "date" },
      { key: "to", label: "To", type: "date" },
    ], [...staffHolidays].sort((a, b) => a.from.localeCompare(b.from)), "Add a staff holiday"),
  };
  document.getElementById("semesters-editor").replaceChildren(websiteEditors.semesters.node);
  document.getElementById("events-editor").replaceChildren(websiteEditors.events.node);
  document.getElementById("holidays-editor").replaceChildren(websiteEditors.holidays.node);
  setWebsiteStatus("");
}

const isDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);

// A new semester's id comes from its name, such as "spring-2030"; saved ones keep theirs, since class times use it.
function semesterId(name, taken) {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "semester";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  taken.add(id);
  return id;
}

function readSemesters() {
  const taken = new Set();
  const rows = websiteEditors.semesters.read();
  for (const { original } of rows) if (original.id) taken.add(original.id);
  return rows.map(({ original, values }, index) => {
    const where = `Semester ${index + 1}${values.name ? ` (${values.name})` : ""}`;
    if (!values.name) throw new Error(`${where} needs a name.`);
    if (!isDate(values.classesBegin) || !isDate(values.classesEnd) || values.classesEnd < values.classesBegin) {
      throw new Error(`${where} needs a first and last day of classes, in order.`);
    }
    if (Boolean(values.finalsBegin) !== Boolean(values.finalsEnd) || (values.finalsBegin && (values.finalsEnd < values.finalsBegin || values.finalsBegin < values.classesEnd))) {
      throw new Error(`${where}: give both finals dates, in order and after classes end, or neither.`);
    }
    return {
      id: original.id || semesterId(values.name, taken),
      name: values.name,
      classesBegin: values.classesBegin,
      classesEnd: values.classesEnd,
      ...(values.finalsBegin ? { finalsBegin: values.finalsBegin, finalsEnd: values.finalsEnd } : {}),
    };
  }).sort((a, b) => a.classesBegin.localeCompare(b.classesBegin));
}

function readDated(editor, label, withKind) {
  return editor.read().map(({ values }, index) => {
    const where = `${label} ${index + 1}${values.name ? ` (${values.name})` : ""}`;
    if (!values.name) throw new Error(`${where} needs a name.`);
    if (!isDate(values.from) || !isDate(values.to) || values.to < values.from) throw new Error(`${where} needs a start and end date, in order.`);
    return { name: values.name, ...(withKind ? { kind: values.kind || "holiday" } : {}), from: values.from, to: values.to };
  }).sort((a, b) => a.from.localeCompare(b.from));
}

async function saveWebsiteData(which) {
  const button = document.getElementById(which === "academic" ? "save-academic" : "save-holidays");
  button.disabled = true;
  try {
    const signed = { updatedBy: me.email, updatedAt: new Date().toISOString() };
    if (which === "academic") {
      const saved = { semesters: readSemesters(), events: readDated(websiteEditors.events, "Date", true), source: "https://usc.edu/academic-calendar/", ...signed };
      await Store.saveSetting("academicCalendar", saved);
    } else {
      await Store.saveSetting("staffHolidays", { holidays: readDated(websiteEditors.holidays, "Staff holiday", false), ...signed });
    }
    await refresh();
    renderWebsiteManagement();
    setWebsiteStatus(which === "academic" ? "Saved the academic calendar." : "Saved the staff holidays.");
  } catch (error) {
    setWebsiteStatus(friendlyError(error), true);
  } finally {
    button.disabled = false;
  }
}

// --- Availability Checker ---
// Lets lab managers check anyone's availability at any time, by role, and test times as a visit.

// The five groups, each with its own color. A group's subgroups are its levels; someone in more than one of a group's
// subgroups counts once toward the group.
const CHECK_GROUPS = [
  { key: "managers", label: "Lab Managers", subgroups: [] },
  { key: "phlebotomy", label: "Phlebotomists", subgroups: PHLEBOTOMY_LEVELS },
  { key: "wet", label: "Wet Lab", subgroups: [] },
  { key: "dry", label: "Dry Lab", subgroups: [] },
  { key: "scanning", label: "Scanners", subgroups: ["Level 2 Scanning", "Level 1 Scanning", "Auxiliary Support Scanning", "Wanding/Taping"] },
];
const CHECK_GROUP_MEMBERSHIP = {
  managers: actsAsLabManager,
  wet: (person) => person.skills.includes("Wet Lab"),
  dry: (person) => person.skills.includes("Dry Lab"),
};
// What's ticked in the filters, and which groups are expanded, kept while the checker is re-drawn.
const checkShown = new Set(CHECK_GROUPS.flatMap((group) => [group.key, ...group.subgroups]));
const checkExpanded = new Set();

function groupMembers(group, people) {
  if (!group.subgroups.length) return people.filter(CHECK_GROUP_MEMBERSHIP[group.key]);
  const subgroups = group.subgroups.filter((name) => checkShown.has(name));
  return people.filter((person) => subgroups.some((name) => person.skills.includes(name)));
}

// The group checkboxes, each with its subgroups' checkboxes showing underneath while it's ticked. Built once.
function renderCheckFilters() {
  const holder = document.getElementById("check-filters");
  if (holder.children.length) return;
  const box = (name, label, className, subs) => {
    const field = el("label", `check-field ${className}`);
    const input = el("input");
    input.type = "checkbox";
    input.checked = checkShown.has(name);
    input.addEventListener("change", () => {
      if (input.checked) checkShown.add(name);
      else checkShown.delete(name);
      if (subs) subs.hidden = !input.checked;
      renderAvailabilityCheck();
    });
    field.append(input, label);
    return field;
  };
  holder.append(el("strong", "check-filters-title", "Show"));
  for (const group of CHECK_GROUPS) {
    const node = el("div", `check-filter group-${group.key}`);
    const subs = group.subgroups.length ? el("div", "check-filter-subs") : null;
    node.append(box(group.key, group.label, "check-filter-group", subs));
    if (subs) {
      subs.hidden = !checkShown.has(group.key);
      for (const name of group.subgroups) subs.append(box(name, name, "check-filter-sub"));
      node.append(subs);
    }
    holder.append(node);
  }
}

// When someone busy at a time is next free that day, if they are.
function nextFreeText(person, at) {
  const [stretch] = freeIntervals(person, at, 22 * 60);
  return stretch ? `free from ${clockTime(stretch[0])}` : "not free again today";
}

// One person's line under an expanded group: free, partly free (with when), or busy.
function checkPeopleRows(people, from, to, at) {
  const free = [];
  const part = [];
  const busy = [];
  for (const person of people) {
    if (at) (freeBetween(person, at, at + 1) ? free : busy).push(person);
    else if (freeBetween(person, from, to)) free.push(person);
    else if (freeStretches(person, from, to).length) part.push(person);
    else busy.push(person);
  }
  const rows = [];
  const line = (className, label, text) => {
    const row = el("div", `check-people ${className}`);
    row.append(el("span", "check-people-label", label), el("span", "", text));
    rows.push(row);
  };
  if (!people.length) line("muted", "", "No one has this training.");
  if (free.length) line("", at ? "Free:" : "Free the whole time:", free.map((person) => person.name).join(", "));
  if (part.length) line("muted", "Free part of the time:", part.map((person) => `${person.name} (${freeStretches(person, from, to).join(", ")})`).join("; "));
  if (busy.length) line("muted", "Not free:", busy.map((person) => at ? `${person.name} (${nextFreeText(person, at)})` : person.name).join(", "));
  return { rows, free: free.length, part: part.length, total: people.length };
}

function checkGroupCard(group, people, from, to, at) {
  const members = groupMembers(group, people);
  const summary = checkPeopleRows(members, from, to, at);
  const card = el("details", `check-group group-${group.key}`);
  card.open = checkExpanded.has(group.key);
  card.addEventListener("toggle", () => {
    if (card.open) checkExpanded.add(group.key);
    else checkExpanded.delete(group.key);
  });
  const head = el("summary", "check-group-head");
  const state = summary.free ? "check-count-ok" : summary.part ? "check-count-part" : "check-count-none";
  const counts = el("span", `check-count ${state}`, `${summary.free} of ${summary.total} free${at ? "" : " the whole time"}`);
  head.append(el("span", "check-group-dot"), el("strong", "", group.label), counts);
  if (summary.part) head.append(el("span", "check-count-extra muted", `+${summary.part} part of the time`));
  card.append(head);
  const body = el("div", "check-group-body");
  if (group.subgroups.length) {
    for (const name of group.subgroups.filter((sub) => checkShown.has(sub))) {
      const sub = checkPeopleRows(people.filter((person) => person.skills.includes(name)), from, to, at);
      const node = el("div", "check-subgroup");
      node.append(el("div", "check-subgroup-head", sub.total ? `${name} · ${sub.free} of ${sub.total} free` : name), ...sub.rows);
      body.append(node);
    }
    if (!body.children.length) body.append(el("p", "muted", "Tick a level above to see it."));
  } else {
    body.append(...summary.rows);
  }
  card.append(body);
  return card;
}

function checkPartBox(title, result) {
  const state = staffingState(result);
  const box = el("div", state === "problem" ? "slot-issues" : state === "tight" ? "slot-tight-box" : "check-ok");
  box.append(el("strong", "", `${title}: ${state === "problem" ? "can't be fully staffed" : state === "tight" ? "can be staffed, with care" : "able to be staffed"}`));
  for (const problem of result.problems) box.append(el("div", "", problem));
  if (result.tight) box.append(el("div", "", `Tight timing: ${result.timing}`));
  for (const warning of result.warnings || []) box.append(el("div", "", `Warning: ${warning}`));
  return box;
}

function renderAvailabilityCheck() {
  if (!isReviewer()) return;
  const dateInput = document.getElementById("check-date");
  if (!dateInput.value) dateInput.value = dateToIso(startOfDay(new Date()));
  renderCheckFilters();
  const iso = dateInput.value;
  // At a specific time there's no range to test as a visit, so only who's free is shown.
  const atTime = document.getElementById("check-mode").value === "at";
  document.getElementById("check-start-label").textContent = atTime ? "At" : "From";
  document.getElementById("check-end-field").hidden = atTime;
  document.getElementById("check-kind-field").hidden = atTime;
  const start = document.getElementById("check-start").value;
  const end = document.getElementById("check-end").value;
  const kind = atTime ? "any" : document.getElementById("check-kind").value;
  const out = document.getElementById("check-results");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || !validTime(start) || (!atTime && kind !== "full" && (!validTime(end) || end <= start))) {
    out.replaceChildren(el("p", "muted", atTime ? "Pick a date and a time." : "Pick a date and a start time, with an end time after it."));
    return;
  }
  const data = staffingData();
  const nodes = [el("h3", "", `${formatIsoWithDay(iso)}, ${atTime ? `at ${formatTime(start)}` : `${formatTime(start)}${kind === "full" ? "" : ` – ${formatTime(end)}`}`}`)];
  const holiday = staffHolidayOn(iso, staffHolidays);
  if (holiday) nodes.push(el("p", "notice", `${holiday.name} is a USC staff holiday, so there are no visits that day.`));
  let from = toMinutes(start);
  let to = kind === "full" ? from + VISIT_MINUTES : toMinutes(end);
  if (kind !== "any") {
    const later = (minutes) => minutesToTime(from + minutes);
    const appointment = kind === "full"
      ? { lab: { start, end: later(120) }, scan: { start: later(120), end: later(240), wandingRequired: true } }
      : kind === "lab" ? { lab: { start, end }, scan: null } : { lab: null, scan: { start, end, wandingRequired: true } };
    const window = visitWindow(appointment);
    [from, to] = [window.start, window.end];
    if (kind === "full") nodes.push(el("p", "muted", `A full visit runs 4 hours, ${clockTime(from)} – ${clockTime(to)}: the lab portion for the first 2 hours and the scan for the next 2. Until isn't used.`));
    for (const part of ["lab", "scan"].filter((name) => appointment[name])) {
      const slot = appointment[part];
      nodes.push(checkPartBox(`${part === "lab" ? "Lab" : "Scan"}, ${formatTime(slot.start)} – ${formatTime(slot.end)}`, evaluateVisitPart(iso, appointment, part, data)));
    }
  }
  const people = candidatesOn(iso, data, () => true);
  const groups = CHECK_GROUPS.filter((group) => checkShown.has(group.key));
  if (groups.length) {
    const list = el("div", "check-groups");
    for (const group of groups) list.append(checkGroupCard(group, people, from, to, atTime ? from : null));
    nodes.push(el("p", "muted check-hint", "Click a group to see who's free, by level."), list);
  } else {
    nodes.push(el("p", "muted", "Tick a group above to see its availability."));
  }
  out.replaceChildren(...nodes);
}

// --- The Lab Calendar: open slots and scheduled visits ---
// Every weekday that isn't a staff holiday has an open 9:00 AM – 1:00 PM slot, from November 5, 2026 and up to 60 days
// ahead. Bookers book a slot; a reviewer confirms the booking, recording the scan time, and staffs it.

function onLabCalendar(iso, appointment) {
  return iso >= BOOKING_STARTS || Boolean(appointment.booking) || Boolean(appointment.confirmed);
}

function renderAppointmentsColumn(column, iso) {
  const day = visitsOn(iso);
  const visits = day.filter((appointment) => onLabCalendar(iso, appointment));
  const items = visits.flatMap((appointment, index) => {
    const status = visitStatus(appointment);
    const number = day.length > 1 ? day.findIndex((visit) => visitKey(visit) === visitKey(appointment)) + 1 : 0;
    // Confirmed visits show their lab portion and scan, and the wrap-up when the two end before the visit does; open and
    // booked ones are one block for the whole visit.
    if (status !== "confirmed") {
      const window = visitWindow(appointment);
      return [{ start: minutesToTime(window.start), end: minutesToTime(window.end), appointment, status, number, part: null }];
    }
    const wrapUp = wrapUpPortion(appointment);
    return [
      ...["lab", "scan"].filter((kind) => appointment[kind])
        .map((kind) => ({ start: appointment[kind].start, end: appointment[kind].end, appointment, status, number, part: kind })),
      ...(wrapUp ? [{ start: minutesToTime(wrapUp.start), end: minutesToTime(wrapUp.end), appointment, status, number, part: "wrapUp" }] : []),
    ];
  });
  for (const { block: item, lane, laneCount } of layoutDay(items)) {
    const { appointment, status, part } = item;
    // A block under 2 hours (such as a 1.5-hour scan) puts its time on the title's line, so its tags still fit. Hovering
    // over any block shows all of it.
    const short = toMinutes(item.end) - toMinutes(item.start) < 120;
    const node = el("div", `visit-block visit-${status}${appointment.booking === "rebooking" ? " visit-rebooking" : ""}${short ? " visit-short" : ""}`);
    placeBlock(node, item.start, item.end, lane, laneCount);
    node.style.setProperty("--block-height", heightFor(item.start, item.end));
    const title = status === "open"
      ? (appointment.booking === "rebooking" ? "Open Slot · Booking Cancelled" : "Open Participant Slot")
      : status === "booked" ? "BOOKED · Waiting for Confirmation" : `Scheduled · ${{ lab: "Lab", scan: "Scan", wrapUp: "Wrap-up" }[part]}`;
    // A scheduled lab or scan with a note for its staff starts with 📝 [SEE NOTE], as on the staff's calendar events.
    const noted = part && part !== "wrapUp" && appointment[part === "lab" ? "labNote" : "scanNote"] ? `${SEE_NOTE} ` : "";
    const heading = el("strong", "", `${noted}${item.number ? `Visit ${item.number} · ` : ""}${title}`);
    const time = el(short ? "span" : "div", "slot-time", `${formatTime(item.start)} – ${formatTime(item.end)}`);
    if (short) heading.append(" ", time);
    node.append(heading, ...(short ? [] : [time]));
    const chips = el("div", "slot-chips");
    if (part !== "wrapUp" && unusualTimes(appointment, part || undefined, isStaffed(appointment)).length) chips.append(el("span", "slot-chip chip-unusual", SEE_TIME));
    if (part !== "lab" && part !== "wrapUp" && shortenedScan(appointment)) chips.append(el("span", "slot-chip chip-shortened", SHORTENED_SCAN));
    if (day.length > 1) chips.append(el("span", "slot-chip chip-many", `👥 ${day.length} participants`));
    if (status === "booked" && appointment.requestedStart) chips.append(el("span", "slot-chip chip-rebooking", `Asked to start ${formatTime(appointment.requestedStart)}`));
    if (status === "confirmed" && isReviewer()) {
      const doc = staffingFor(appointment);
      chips.append(el("span", `slot-chip ${doc ? "chip-staffed" : "chip-open"}`, doc ? "Staffed" : "Not staffed yet"));
    }
    if (chips.children.length) node.append(chips);
    const doc = status === "confirmed" ? staffingFor(appointment) : null;
    const team = doc ? staffLine(appointment, part, doc) : "";
    if (team) node.append(el("div", "slot-staff", team));
    if (staffingOverlay && isReviewer() && !doc && part !== "wrapUp") node.append(blockStaffingInfo(iso, appointment, part));
    if (staffingOverlay && overlayPerson && isOnVisit(overlayPerson, appointment)) node.classList.add("person-on");
    node.title = [heading.textContent, ...(short ? [time.textContent] : []), ...[...chips.children].map((chip) => chip.textContent), ...(team ? [team] : [])].join(" · ");
    // Lab managers can drag any block to move it, or drag its top or bottom edge to change when it starts or ends. The
    // wrap-up follows from the visit's other times, so it only opens the visit.
    if (isReviewer()) {
      makeInteractive(node, {
        start: item.start,
        end: item.end,
        draggable: part !== "wrapUp",
        onOpen: () => openLabCalendarDialog(iso, appointment),
        onCommit: async (start, end) => {
          try {
            await saveVisitTimes(appointment, draggedParts(appointment, part, item, start, end));
            setCalendarStatus(`Times changed: ${partsText(freshVisit(iso, appointment))}.`);
          } catch (error) {
            renderWeek();
            setCalendarStatus(friendlyError(error), !error.calledOff);
          }
        },
      });
    } else {
      makeClickable(node, () => openLabCalendarDialog(iso, appointment));
    }
    column.append(node);
  }
  renderStaffingOverlay(column, iso, visits);
}

// --- Staffing info on the Lab Calendar (lab managers) ---
// Off by default, so the Lab Calendar looks the same as everyone else's. Turned on, each visit that isn't staffed yet
// shows whether it can be staffed and who's suggested; a day with no visit shows the usual 9–11 Lab and 11–1 Scan
// slots (faded) with who's free; and picking someone shades the times they can't be in the lab and outlines the visits
// they're on. It replaced the separate Staffing calendar.

function renderStaffingTools() {
  const tools = document.getElementById("staffing-tools");
  tools.hidden = !(isAppointmentsView() && isReviewer());
  if (tools.hidden) return;
  document.getElementById("staffing-overlay").checked = staffingOverlay;
  document.getElementById("staffing-options").hidden = !staffingOverlay;
  const select = document.getElementById("person-overlay");
  const option = (value, text) => {
    const node = el("option", "", text);
    node.value = value;
    return node;
  };
  select.replaceChildren(option("", "Nobody"), ...[...members].sort((a, b) => a.name.localeCompare(b.name)).map((member) => option(member.email, member.name)));
  select.value = overlayPerson;
}

// A visit block's staffing line: whether it can be staffed, and who's suggested.
function blockStaffingInfo(iso, appointment, part) {
  const kinds = part ? [part] : ["lab", "scan"].filter((kind) => appointment[kind]);
  const results = kinds.map((kind) => evaluateSlot(iso, appointment, kind));
  const states = results.map(staffingState);
  const state = states.includes("problem") ? "problem" : states.includes("tight") ? "tight" : "ready";
  const worst = results[states.indexOf(state)];
  const box = el("div", `block-staffing avail-status-${state}`);
  box.append(el("div", "avail-status", statusText(worst)));
  const suggested = kinds.map((kind) => suggestedStaff(iso, appointment, kind)).filter(Boolean).join(" · ");
  if (suggested) box.append(el("div", "slot-suggested", `⭐ ${suggested}`));
  return box;
}

function isOnVisit(email, appointment) {
  const doc = staffingFor(appointment);
  return Boolean(doc) && staffRoles(appointment, doc).some((role) => role.email === email);
}

// The times someone can't be in the lab on a day: their classes and standing conflicts, and part-day time off.
function personBusyOn(email, iso) {
  const date = new Date(`${iso}T12:00:00`);
  const dayName = DAYS[(date.getDay() + 6) % 7];
  return blocks.filter((block) => block.ownerEmail === email && block.from <= iso && (!block.to || iso <= block.to) && (block.type === "ooo"
    ? Boolean(block.start)
    : block.days.includes(dayName) && !(block.skipDates || []).includes(iso) && repeatsOn(block, iso) && (block.type !== "class" || classesMeet(iso))));
}

function withPersonAllDay(cell, iso) {
  if (!staffingOverlay || !overlayPerson) return cell;
  const away = blocks.find((block) => block.ownerEmail === overlayPerson && block.type === "ooo" && !block.start && block.from <= iso && iso <= block.to);
  if (away) cell.append(el("div", "event event-person-away", `${nameFor(overlayPerson)}: out of office${away.status === "pending" ? " (pending)" : ""}`));
  return cell;
}

function renderStaffingOverlay(column, iso, visits) {
  if (!staffingOverlay) return;
  if (!visits.length) renderLabColumn(column, iso, { reference: true });
  if (!overlayPerson) return;
  for (const block of personBusyOn(overlayPerson, iso)) {
    const band = el("div", "person-busy");
    placeBlock(band, block.start, block.end, 0, 1);
    band.title = `${nameFor(overlayPerson)} can't be in the lab ${formatTime(block.start)} – ${formatTime(block.end)}${block.note ? ` (${block.note})` : ""}`;
    band.append(el("span", "person-busy-label", block.type === "class" ? "Class" : block.type === "ooo" ? "Time off" : block.note || "Conflict"));
    column.prepend(band);
  }
}

// What clicking a visit on the Lab Calendar does depends on where it is in booking and who's looking.
function openLabCalendarDialog(iso, appointment) {
  const status = visitStatus(appointment);
  if (isReviewer()) {
    if (status === "open") return openSlotTimesDialog(iso, appointment);
    if (status === "booked") return openConfirmDialog(iso, appointment);
    return openScheduledDialog(iso, appointment);
  }
  if (isBooker() && status === "open") return openBookDialog(iso, appointment);
  if (isBooker() && appointment.bookedBy === me.email) return openMyBookingDialog(iso, appointment);
  return openVisitInfoDialog(iso, appointment);
}

function visitHeading(iso, appointment) {
  const number = visitNumber(iso, appointment);
  const count = visitsOn(iso).length;
  const lines = [el("p", "muted", `${formatIsoWithDay(iso)} · ${number ? `Visit ${number}, ` : ""}${visitTimesText(appointment)}${visitPartsLabel(appointment) ? ` · ${visitPartsLabel(appointment)}` : ""}`)];
  if (count > 1) lines.push(el("p", "notice", `👥 ${count} participants are scheduled this day.`));
  return lines;
}

// A visit's times: for a full visit its start and scan times (the lab portion follows from them), or a single part's
// own times.
function visitTimesEditor(appointment, startTime) {
  const node = el("div", "visit-times");
  const preview = el("p", "muted visit-times-preview");
  // Whether wanding/taping is needed is chosen while staffing, so changing the times keeps it as it is.
  const wandingRequired = !appointment.scan || appointment.scan.wandingRequired !== false;
  const full = Boolean(appointment.lab && appointment.scan);
  const window = visitWindow(appointment);
  const fields = full
    ? { start: inputOf("time", startTime || minutesToTime(window.start)), scanStart: inputOf("time", appointment.scan.start), scanEnd: inputOf("time", appointment.scan.end) }
    : { start: inputOf("time", (appointment.lab || appointment.scan).start), end: inputOf("time", (appointment.lab || appointment.scan).end) };
  const read = () => {
    const values = Object.fromEntries(Object.entries(fields).map(([key, input]) => [key, input.value]));
    if (!Object.values(values).every(validTime)) throw new Error("Please fill in every time.");
    if (full) {
      if (values.scanEnd <= values.scanStart) throw new Error("The scan has to end after it starts.");
      return visitPartsFrom(values.start, values.scanStart, values.scanEnd, wandingRequired);
    }
    if (values.end <= values.start) throw new Error("The end time must be after the start time.");
    return appointment.lab ? { lab: { ...appointment.lab, start: values.start, end: values.end }, scan: null } : { lab: null, scan: { start: values.start, end: values.end, wandingRequired } };
  };
  const update = () => {
    try {
      const parts = read();
      preview.textContent = partsText(parts);
    } catch (error) {
      preview.textContent = error.message;
    }
  };
  const row = el("div", "field-row");
  if (full) row.append(labeled("Visit starts", fields.start), labeled("Scan starts", fields.scanStart), labeled("Scan ends", fields.scanEnd));
  else row.append(labeled("Starts", fields.start), labeled("Ends", fields.end));
  for (const input of Object.values(fields)) input.addEventListener("change", update);
  node.append(row, preview);
  update();
  return { node, read };
}

// Saves new times for a visit. Moving the lab portion moves its phlebotomy and Wet Lab times with it.
async function saveVisitTimes(appointment, parts, changes = {}) {
  const doc = staffingFor(appointment);
  const delta = doc && doc.lab && appointment.lab && parts.lab ? toMinutes(parts.lab.start) - toMinutes(appointment.lab.start) : 0;
  const moved = delta ? { ...withoutId(doc), lab: { ...doc.lab, phlebotomyAt: shiftClock(doc.lab.phlebotomyAt, delta), wetLabStart: shiftClock(doc.lab.wetLabStart, delta) } } : null;
  if (doc) {
    await confirmEmails("Change Visit Times", [
      staffGroup(appointment.date, visitKey(appointment), { appointment, doc }, { appointment: { ...appointment, ...parts }, doc: moved || doc }),
    ]);
  }
  await Store.saveAppointment(appointment, appointmentData(appointment, { ...parts, ...changes }));
  if (moved) await Store.saveStaffing(doc.visitKey, moved);
  pingSync();
  await refresh();
}

// A visit's new times after one of its Lab Calendar blocks is dragged from `item`'s times to `start`–`end`. A scheduled
// visit's lab portion and scan are separate blocks (`part`), each changed on its own. An open or booked visit is one
// block: moving it moves both parts, its top edge changes when the visit starts and its bottom edge when it ends.
function draggedParts(appointment, part, item, start, end) {
  const parts = { lab: appointment.lab ? { ...appointment.lab } : null, scan: appointment.scan ? { ...appointment.scan } : null };
  if (part) {
    parts[part] = { ...parts[part], start, end };
  } else if (toMinutes(end) - toMinutes(start) === toMinutes(item.end) - toMinutes(item.start)) {
    return shiftedParts(appointment, toMinutes(start) - toMinutes(item.start));
  } else {
    const first = parts.lab || parts.scan;
    const last = parts.scan || parts.lab;
    if (start !== item.start) first.start = start;
    if (end !== item.end) last.end = end;
  }
  // The lab portion ends when the scan starts, if the scan is moved into it.
  if (parts.lab && parts.scan && parts.scan.start < parts.lab.end) parts.lab.end = parts.scan.start;
  for (const kind of ["lab", "scan"]) {
    if (parts[kind] && parts[kind].end <= parts[kind].start) {
      throw new Error(`That leaves no time for the ${kind === "lab" ? "lab portion" : "scan"}. Open the visit to change its times instead.`);
    }
  }
  return parts;
}

// --- Notes on a visit ---
// Lab managers can leave a note for the lab staff and one for the scan staff, which go at the top of those calendar
// events. A booker can leave a note for the lab managers, which mustn't identify the participant.

const NOTE_LENGTH = 500;

function noteBox(value, placeholder) {
  const box = el("textarea", "note-input");
  box.maxLength = NOTE_LENGTH;
  box.rows = 2;
  box.value = value || "";
  if (placeholder) box.placeholder = placeholder;
  return box;
}

// The lab and scan notes for whichever parts a visit has. `read()` gives { labNote, scanNote }.
function staffNotes(appointment) {
  const node = el("div", "staff-notes-fields");
  const boxes = {};
  for (const [part, key, label] of [["lab", "labNote", "Note for the lab staff"], ["scan", "scanNote", "Note for the scan staff"]]) {
    if (!appointment[part]) continue;
    boxes[key] = noteBox(appointment[key], "Optional. Shown first on their calendar event.");
    node.append(labeled(label, boxes[key]));
  }
  const copy = (key, text) => {
    const box = boxes[key];
    box.value = box.value.trim() ? `${box.value.trim()} ${text}` : text;
  };
  return { node, read: () => Object.fromEntries(Object.entries(boxes).map(([key, box]) => [key, box.value.trim()])), copy };
}

// The booker's note, with buttons to copy it into the lab or scan staff's note when `onCopy(key)` is given.
function bookerNoteLine(appointment, onCopy) {
  if (!appointment.bookerNote) return [];
  const line = el("div", "booker-note");
  line.append(el("strong", "", `Note from ${appointment.bookedByName || "the booker"}: `), appointment.bookerNote);
  if (onCopy) {
    const buttons = el("div", "booker-note-copy");
    for (const [part, key, label] of [["lab", "labNote", "Copy to lab staff note"], ["scan", "scanNote", "Copy to scan staff note"]]) {
      if (!appointment[part]) continue;
      const button = el("button", "link-button", label);
      button.type = "button";
      button.addEventListener("click", () => onCopy(key));
      buttons.append(button);
    }
    line.append(buttons);
  }
  return [line];
}

// A visit's lab portion and scan, both moved by `minutes`.
function shiftedParts(appointment, minutes) {
  const shift = (part) => (part ? { ...part, start: shiftClock(part.start, minutes), end: shiftClock(part.end, minutes) } : null);
  return { lab: shift(appointment.lab), scan: shift(appointment.scan) };
}

function freshVisit(iso, appointment) {
  return visitsOn(iso).find((visit) => visitKey(visit) === visitKey(appointment)) || appointment;
}

// Reviewers: change an open slot's times before anyone books it, with who's available for it.
function openSlotTimesDialog(iso, appointment) {
  const times = visitTimesEditor(appointment);
  const body = [...visitHeading(iso, appointment), times.node];
  if (appointment.booking === "rebooking") body.push(el("p", "notice", `A booking for this slot was cancelled${appointment.bookedByName ? ` by ${appointment.bookedByName}` : ""}${appointment.cancelReason ? ` (reason: ${appointment.cancelReason})` : ""}. It's open to rebook.`));
  body.push(visitAvailability(iso, appointment));
  openDialog("Open Participant Slot", body, [
    dialogButton("Save times", "primary", async () => {
      await saveVisitTimes(appointment, times.read());
      return "Slot times saved.";
    }),
    dialogButton("Mark booked", "secondary", async () => {
      await setBooking(appointment, "booked");
      return "Marked booked. Confirm it to record the scan time.";
    }),
    cancelButton(iso, appointment, () => openSlotTimesDialog(iso, appointment)),
  ]);
}

// Reviewers: confirm a booking, recording the scan time and approving or changing any start time the booker asked for.
function openConfirmDialog(iso, appointment) {
  const times = visitTimesEditor(appointment, appointment.requestedStart || "");
  const body = [...visitHeading(iso, appointment)];
  body.push(el("p", "", `Booked by ${appointment.bookedByName || appointment.bookedBy}${appointment.bookedAt ? ` on ${formatIso(String(appointment.bookedAt).slice(0, 10))}` : ""}.`));
  if (appointment.requestedStart) {
    body.push(el("p", "notice", `${appointment.bookedByName || "The booker"} asked to start at ${formatTime(appointment.requestedStart)} instead. It's filled in below: keep it to approve, or change it.`));
  }
  body.push(el("h3", "", "Visit and Scan Times"), times.node, el("p", "muted", "Record the scan time you booked. The lab portion runs 2 hours from the start, or until the scan if that's sooner."));
  const notes = staffNotes(appointment);
  body.push(el("h3", "", "Notes for Staff"), ...bookerNoteLine(appointment, (key) => notes.copy(key, appointment.bookerNote)), notes.node);
  body.push(visitAvailability(iso, appointment));
  // Confirming goes straight on to staffing, with the suggested team filled in. Once the booking form is set up, the
  // Screener ID is already on LCL Avail Visits, so there's nothing to add by hand.
  const confirm = (thenStaff) => async () => {
    await saveVisitTimes(appointment, times.read(), { confirmed: true, confirmedBy: me.email, confirmedAt: new Date().toISOString(), requestedStart: "", ...notes.read() });
    const confirmed = freshVisit(iso, appointment);
    if (!calendarSettings.bookingForm) openConfirmedReminder(iso, confirmed);
    else if (thenStaff) openStaffingDialog(iso, confirmed);
    return thenStaff ? "" : "Booking confirmed.";
  };
  openDialog("Confirm Booking", body, [
    dialogButton("Confirm and staff", "primary", confirm(true)),
    dialogButton("Confirm only", "secondary", confirm(false)),
    cancelButton(iso, appointment, () => openConfirmDialog(iso, appointment)),
  ]);
}

// Shown straight after confirming: participant details go on the lab's Google Calendar by hand, never on this site.
function openConfirmedReminder(iso, appointment) {
  openDialog("Booking Confirmed", [
    el("p", "", `${formatIsoWithDay(iso)} · ${partsText(appointment)}`),
    el("p", "reminder-box", "Now add this appointment to the lab's appointment calendar in Google Calendar, with the participant ID and other study details. Participant information goes there only, never on this site."),
    el("p", "muted", "Next, staff the visit from the suggested staffing."),
  ], [
    switchButton("Staff this visit", "primary", () => openStaffingDialog(iso, freshVisit(iso, appointment))),
    closeButton(),
  ]);
}

// Reviewers: a confirmed visit, with its staffing and who's available. Staffing, times, the booking and cancelling are
// all done from here.
function openScheduledDialog(iso, appointment) {
  const doc = staffingFor(appointment);
  const body = [...visitHeading(iso, appointment), el("p", "", partsText(appointment))];
  for (const note of timeNotes(appointment)) body.push(el("p", "booking-unusual", note));
  body.push(el("p", "muted", `Booked by ${appointment.bookedByName || appointment.bookedBy || "a reviewer"}${appointment.confirmedBy ? `, confirmed by ${nameFor(appointment.confirmedBy)}` : ""}.`));
  body.push(...bookerNoteLine(appointment));
  for (const [key, label] of [["labNote", "Note for the lab staff"], ["scanNote", "Note for the scan staff"]]) {
    if (appointment[key]) body.push(el("p", "staff-note-line", `${label}: ${appointment[key]}`));
  }
  body.push(staffingSummary(iso, appointment), visitAvailability(iso, appointment, !doc));
  openDialog("Scheduled Visit", body, [
    switchButton(doc ? "Change staffing" : "Staff this visit", "primary", () => openStaffingDialog(iso, appointment)),
    switchButton("Change times", "secondary", () => openEditScheduledDialog(iso, appointment)),
    doc && iso >= dateToIso(startOfDay(new Date())) ? dialogButton("Re-send staff emails", "secondary", () => resendStaffEmails(iso, appointment, doc)) : null,
    cancelButton(iso, appointment, () => openScheduledDialog(iso, appointment)),
  ]);
}

// Lab managers can email a visit's staff their assignment again, with nothing changed: the usual pop-up lists everyone
// on it, to untick, reword or add a message to. The Apps Script sends them within a few seconds (see staffResends).
async function resendStaffEmails(iso, appointment, doc) {
  const key = visitKey(appointment);
  const entry = visitStaffEntry({ ...appointment, date: iso }, doc, visitsOn(iso).length);
  const recipients = Object.entries(entry.people).map(([email, roles]) => ({
    email,
    name: nameFor(email),
    email_text: { greeting: `Hi ${nameFor(email)},`, body: plainEmailText(staffChangeText({ type: "reminder", key, visit: entry, roles }, formatIsoWithDay)) },
  }));
  const [choice] = await askEmails("Re-send Staff Emails", [{ kind: "staff", ref: key, label: "Staff on this visit", recipients }]) || [null];
  if (!choice) {
    const stop = new Error("Nothing was sent.");
    stop.calledOff = true;
    throw stop;
  }
  const chosen = recipients.filter((person) => !choice.none && !choice.skip.includes(person.email));
  if (!chosen.length) return "Nothing was sent, since everyone was unticked.";
  await Store.createStaffResend({
    visitKey: key,
    date: iso,
    recipients: chosen.map((person) => ({ email: person.email, text: ((choice.bodies || []).find((body) => body.email === person.email) || {}).text || "" })),
    message: choice.message || "",
    by: me.email,
    byName: me.name,
    createdAt: new Date().toISOString(),
  });
  pingSync();
  return `Re-sending to ${andList(chosen.map((person) => person.name))}. They'll usually get it within a minute (at most 10).`;
}

// One Cancel button for a visit. When there's more than one way to cancel it (the booking, one part, or the whole
// visit), it asks which; `back` reopens the visit.
function cancelButton(iso, appointment, back) {
  const choices = [];
  if (appointment.booking === "booked") {
    choices.push({ label: "The booking", help: "The participant cancelled. The slot opens again so it can be rebooked, and its staffing is kept.", run: async () => {
      await cancelBooking(appointment);
      return "Booking cancelled. The slot is open again for rebooking.";
    } });
  }
  if (appointment.lab && appointment.scan) {
    choices.push({ label: "Just the lab", help: "The participant only comes for the scan.", run: () => cancelSlot(appointment, "lab") });
    choices.push({ label: "Just the scan", help: "The participant only comes for the lab.", run: () => cancelSlot(appointment, "scan") });
  }
  const number = visitNumber(iso, appointment);
  choices.push({ label: "The whole visit", help: "Removes the visit and its staffing. It won't be rebooked.", run: () => cancelAppointment(appointment) });
  if (choices.length === 1) {
    return confirmingButton(number ? `Cancel visit ${number}` : "Cancel", "Click again to cancel it", "secondary danger", choices[0].run);
  }
  return switchButton("Cancel…", "secondary danger", () => {
    const options = el("fieldset", "cancel-choices");
    options.append(el("legend", "", "What should be cancelled?"));
    const radios = choices.map((choice, index) => {
      const radio = el("input");
      radio.type = "radio";
      radio.name = "cancel-choice";
      radio.value = String(index);
      radio.checked = index === 0;
      const label = el("label", "cancel-choice");
      const text = el("span", "");
      text.append(el("strong", "", choice.label), el("span", "muted", choice.help));
      label.append(radio, text);
      options.append(label);
      return radio;
    });
    openDialog(number ? `Cancel Visit ${number}` : "Cancel", [...visitHeading(iso, appointment), options], [
      dialogButton("Cancel it", "primary danger", () => choices[Number(radios.find((radio) => radio.checked).value)].run()),
      switchButton("Go back", "secondary", back),
    ]);
  });
}

function openEditScheduledDialog(iso, appointment) {
  const times = visitTimesEditor(appointment);
  openDialog("Change Visit Times", [...visitHeading(iso, appointment), times.node, el("p", "muted", "Staff are told about changed times with the next update, if staff emails are on.")], [
    dialogButton("Save times", "primary", async () => {
      await saveVisitTimes(appointment, times.read());
      return "Visit times saved.";
    }),
    switchButton("Back", "secondary", () => openScheduledDialog(iso, appointment)),
    closeButton(),
  ]);
}

// Bookers: book an open slot as it is, or ask for a different start time between 8:00 and 10:00 AM.
function openBookDialog(iso, appointment) {
  const start = minutesToTime(visitWindow(appointment).start);
  const select = el("select");
  const option = (value, text) => {
    const node = el("option", "", text);
    node.value = value;
    return node;
  };
  select.append(option("", `As scheduled (${formatTime(start)})`), ...REQUESTABLE_STARTS.filter((time) => time !== start)
    .map((time) => option(time, `Ask for ${formatTime(time)} (needs a lab manager's approval)`)));
  // Once the booking form exists, the note goes in the form with the Screener ID instead of here.
  const usesForm = Boolean(bookingFormUrl(iso, appointment));
  const note = usesForm ? { node: null, read: () => "" } : bookerNoteField();
  openDialog("Book This Slot", [
    ...visitHeading(iso, appointment),
    el("p", "", partsText(appointment)),
    labeled("Start time", select),
    ...(usesForm ? [] : [labeled("Note (optional)", note.node)]),
    el("p", "notice", bookingFormUrl(iso, appointment)
      ? "Don't enter participant information here. After you book, a short form opens in a new tab with this visit filled in: add the Screener ID there, and any note for the lab managers, and submit it."
      : "Don't enter participant information here. After you book, a new tab shows your email to the reviewers and which account it sends from, then opens it in Gmail: add the Screener ID and send it."),
  ], [
    dialogButton("Mark booked", "primary", async () => {
      const requested = select.value;
      const text = note.read();
      if (text) {
        const ok = await askToProceed("Check Your Note",
          "Please confirm your note doesn't include any participant identifiers (name, address, email, phone number, date of birth, etc.) or study ID.", "Confirm NO identifiers included; proceed with booking");
        if (!ok) {
          const stop = new Error("Nothing was changed. Edit the note, then book again.");
          stop.calledOff = true;
          throw stop;
        }
      }
      // The tab opens now, while the click still counts, since browsers block tabs opened after the save.
      const tab = openDraftTab();
      try {
        await setBooking(appointment, "booked", requested, text);
      } catch (error) {
        if (tab) tab.close();
        throw error;
      }
      const form = bookingFormUrl(iso, appointment);
      const opened = form ? showBookingForm(tab, form) : showEmailSteps(tab, bookingEmailParts(iso, appointment, requested, text));
      const next = !opened
        ? `Your browser blocked the new tab, so use ${form ? "Add Screener ID" : "Email booking details to reviewers"} on your booking.`
        : form ? "Add the Screener ID (and any note) on the form that opened in a new tab, and submit it." : "Your email to the reviewers is ready in the new tab: copy it into Gmail, add the Screener ID and send it.";
      return requested ? `Booked, asking to start at ${formatTime(requested)}. ${next}` : `Booked. ${next}`;
    }),
    closeButton(),
  ]);
}

// A booker's note box. Its hint is shown over the empty box, since a plain placeholder can't be bold or underlined.
function bookerNoteField() {
  const node = el("div", "note-field");
  const box = noteBox("", "");
  box.setAttribute("aria-label", "Note to lab managers. Do not include any identifiers or study IDs.");
  const hint = el("div", "note-hint");
  const warning = el("strong", "");
  warning.append(el("u", "", "DO NOT INCLUDE ANY IDENTIFIERS OR STUDY IDs"));
  hint.append("Enter a note to lab managers about this appointment/participant, but ", warning,
    '. Examples of notes include: "Participant mentioned they have thin veins", "Participant wears soft contacts", etc. Type note here: ...');
  box.addEventListener("input", () => { hint.hidden = Boolean(box.value); });
  node.append(hint, box);
  return { node, read: () => box.value.trim() };
}

// Bookers: a visit they booked.
function openMyBookingDialog(iso, appointment) {
  const status = visitStatus(appointment);
  const body = [...visitHeading(iso, appointment), el("p", "", partsText(appointment)), el("p", "", status === "confirmed" ? "Confirmed by a lab manager." : "Booked, waiting for a lab manager to confirm it.")];
  if (status === "booked" && appointment.requestedStart) body.push(el("p", "notice", `You asked to start at ${formatTime(appointment.requestedStart)}. A lab manager will approve or change it.`));
  body.push(...bookerNoteLine(appointment));
  for (const note of timeNotes(appointment)) body.push(el("p", "booking-unusual", note));
  body.push(...staffedLines(appointment));
  const actions = [];
  if (status === "booked") actions.push(bookingEmailLink(iso, appointment));
  actions.push(confirmingButton("Cancel booking", "Click again to cancel the booking", "secondary danger", async () => {
    await cancelBooking(appointment);
    return "Booking cancelled. The slot is open again, and the lab managers are emailed automatically.";
  }), closeButton());
  openDialog("Your Booking", body, actions);
}

function openVisitInfoDialog(iso, appointment) {
  const status = visitStatus(appointment);
  openDialog(status === "open" ? "Open Participant Slot" : status === "booked" ? "Booked Visit" : "Scheduled Visit", [
    ...visitHeading(iso, appointment),
    el("p", "", partsText(appointment)),
    ...timeNotes(appointment).map((note) => el("p", "booking-unusual", note)),
    ...staffedLines(appointment),
  ], [closeButton()]);
}

// --- Booking ---
// Bookers see visits, whether they're booked, and who's staffing them, like everyone. Participant details never go
// through this site: bookers email them to reviewers from their own USC email instead.

// Every booking from today on, as the visits they're on.
function bookedVisits() {
  const today = dateToIso(startOfDay(new Date()));
  const dates = [...new Set(appointments.filter((appointment) => appointment.booking && appointment.date >= today).map((appointment) => appointment.date))];
  return dates.flatMap((iso) => visitsOn(iso).filter((appointment) => appointment.booking).map((appointment) => ({ iso, appointment })))
    .sort((a, b) => a.iso.localeCompare(b.iso) || visitWindow(a.appointment).start - visitWindow(b.appointment).start);
}

const PUBLISHED_SITE = "https://lifecoglab.github.io/";

// A link that opens a visit's staffing on the site, for reviewers.
function visitLink(appointment) {
  const here = window.location && window.location.origin && window.location.origin !== "null"
    ? `${window.location.origin}${window.location.pathname}`
    : PUBLISHED_SITE;
  return `${here}#visit=${visitKey(appointment)}`;
}

// The booker's email to the reviewers, sent from their own USC account. The booker types the Screener ID in, so
// participant information only ever travels by email and goes on the lab's own Google Calendar, never this site.
// Cancelled bookings aren't emailed this way: the Apps Script emails lab managers about them automatically.
function bookingEmailParts(iso, appointment, requestedStart = "", bookerNote = appointment.bookerNote || "") {
  // A booker's email goes to the lab managers only, never the PI.
  const to = reviewerContacts.filter((reviewer) => reviewer.role === "reviewer").map((reviewer) => reviewer.email).join(",");
  return {
    to,
    ...bookingEmail({
      when: `${formatIsoWithDay(iso)}, ${visitTimesText(appointment)}`,
      parts: partsText(appointment),
      requestedStart: requestedStart ? formatTime(requestedStart) : "",
      link: visitLink(appointment),
      note: bookerNote,
      from: me.name ? `${me.name} (${me.email})` : me.email,
    }),
  };
}

// Gmail in the browser rather than the computer's mail app, since bookers on the lab computer sign in on the web.
// Gmail alone quietly falls back to whoever is signed in, so the draft goes through Google's account chooser for
// the booker's own account first: it asks them to sign in if they aren't, then opens the draft in that account.
// A link can only fill in plain text, so when the formatted email was copied the body is left for them to paste.
function gmailDraftUrl(email, pasting) {
  const draft = `https://mail.google.com/mail/u/${encodeURIComponent(me.email)}/?view=cm&fs=1&to=${encodeURIComponent(email.to)}`
    + `&su=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(pasting ? "" : email.body)}`;
  return `https://accounts.google.com/AccountChooser?Email=${encodeURIComponent(me.email)}&continue=${encodeURIComponent(draft)}`;
}

function bookingEmailLink(iso, appointment) {
  const form = bookingFormUrl(iso, appointment);
  const button = el("button", "secondary small", form ? "Add Screener ID" : "Email booking details to reviewers");
  button.type = "button";
  button.addEventListener("click", () => {
    if (form) showBookingForm(openDraftTab(), form);
    else showEmailSteps(openDraftTab(), bookingEmailParts(iso, appointment, appointment.requestedStart || ""));
  });
  return button;
}

// The booking form's link with this visit filled in, or "" until the Apps Script has made the form. The Screener ID
// goes in the form, which only the lab managers see; the site never has it. The visit field ends with its date and key
// so the script can find it.
function bookingFormUrl(iso, appointment) {
  const form = calendarSettings.bookingForm;
  if (!form || !form.url || !form.placeholder) return "";
  // The booker's own email goes last, since the form doesn't collect emails (that would offer them a copy of their
  // answers, Screener ID and all).
  const visit = `${formatIsoWithDay(iso)}, ${visitTimesText(appointment)} · ${iso} · ${visitKey(appointment)} · ${me.email}`;
  return form.url.replace(form.placeholder, encodeURIComponent(visit));
}

function showBookingForm(tab, url) {
  if (!tab || tab.closed) return false;
  tab.opener = null;
  tab.location.href = url;
  return true;
}

// A blank tab for the booker's email, or null if the browser blocks it. If it's blocked, the button on the visit
// opens the same email.
function openDraftTab() {
  if (typeof window.open !== "function") return null;
  const tab = window.open("", "_blank");
  if (tab && tab.document) {
    tab.document.title = "Saving your booking…";
    tab.document.body.textContent = "Saving your booking…";
  }
  return tab || null;
}

// Fills the new tab with the email as it will read, the account it sends from and how to send it. Gmail's own draft
// page doesn't show the account, so it's shown here first. Its button copies the formatted email (so the bold and
// highlighting survive) and opens Gmail; if copying fails, Gmail opens with the plain email already in it.
function showEmailSteps(tab, email) {
  if (!tab || tab.closed) return false;
  tab.opener = null;
  const page = tab.document;
  const paste = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "") ? "⌘V" : "Ctrl+V";
  page.title = "Email the Lab Managers";
  page.body.innerHTML = `
    <style>
      body { font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #222; background: #fff; margin: 0; padding: 24px 16px; }
      main { max-width: 680px; margin: 0 auto; }
      h1 { font-size: 22px; margin: 0 0 12px; }
      .from { background: #fdf0f4; border: 1px solid #e7b6c6; border-radius: 8px; padding: 10px 14px; }
      ol { padding-left: 22px; }
      .preview { border: 1px solid #ddd; border-radius: 8px; padding: 14px; margin: 16px 0; font: 14px/1.45 Arial, sans-serif; }
      .preview .subject { color: #555; margin-bottom: 10px; }
      button { font: inherit; font-weight: 600; color: #fff; background: #990000; border: 0; border-radius: 8px; padding: 10px 18px; cursor: pointer; }
      .status { color: #555; }
    </style>
    <main>
      <h1>Email the Lab Managers</h1>
      <p class="from">You're sending this from <strong></strong>. If that account isn't signed in, Google asks you to sign in to it first.</p>
      <ol>
        <li>Click <strong>Copy email and open Gmail</strong>.</li>
        <li>In Gmail, click in the message box and press <strong>${paste}</strong> to paste the email.</li>
        <li>Type the Screener ID after <strong>Screener ID:</strong> and send it.</li>
      </ol>
      <button type="button">Copy email and open Gmail</button>
      <p class="status" hidden></p>
      <div class="preview"><div class="subject"></div><div class="message"></div></div>
    </main>`;
  page.querySelector(".from strong").textContent = me.email;
  page.querySelector(".subject").textContent = `To: ${email.to}  ·  Subject: ${email.subject}`;
  const message = page.querySelector(".message");
  message.innerHTML = email.html;
  const status = page.querySelector(".status");
  page.querySelector("button").addEventListener("click", async () => {
    const copied = await copyFormatted(tab, message, email);
    status.hidden = false;
    status.textContent = copied ? `Copied. In Gmail, click in the message box and press ${paste}.` : "Couldn't copy, so Gmail opens with the email already in it.";
    tab.location.href = gmailDraftUrl(email, copied);
  });
  return true;
}

// Copies the email with its formatting, from the tab the booker just clicked in.
async function copyFormatted(tab, message, email) {
  try {
    if (tab.navigator.clipboard && tab.ClipboardItem) {
      await tab.navigator.clipboard.write([new tab.ClipboardItem({
        "text/html": new tab.Blob([email.html], { type: "text/html" }),
        "text/plain": new tab.Blob([email.body], { type: "text/plain" }),
      })]);
      return true;
    }
  } catch (error) {
    // Falls back to copying the preview below.
  }
  try {
    const range = tab.document.createRange();
    range.selectNodeContents(message);
    const selection = tab.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    const copied = tab.document.execCommand("copy");
    selection.removeAllRanges();
    return copied;
  } catch (error) {
    return false;
  }
}

// Asks the Apps Script to update LCL Visits and send any cancellation emails now, rather than at its next 10-minute
// run. Nothing is sent with it, and if it fails the 10-minute run catches up.
function pingSync() {
  if (typeof SYNC_URL === "undefined" || !SYNC_URL || typeof fetch !== "function") return;
  fetch(SYNC_URL, { method: "POST", mode: "no-cors" }).catch(() => {});
}

function setBookingStatus(text, isError) {
  const status = document.getElementById("booking-status");
  status.textContent = text;
  status.classList.toggle("error", Boolean(isError));
}

const STATUS_TEXT = { open: "Open", booked: "Booked, waiting for confirmation", confirmed: "Confirmed" };

function bookingCard(iso, appointment) {
  const status = appointment.booking === "rebooking" ? "rebooking" : visitStatus(appointment);
  const card = el("div", `booking-card booking-${status}`);
  const main = el("div", "booking-main");
  const number = visitNumber(iso, appointment);
  main.append(
    el("strong", "", `${formatIsoWithDay(iso)} · ${number ? `Visit ${number}, ` : ""}${visitTimesText(appointment)}`),
    el("div", "muted", `${partsText(appointment)}${visitPartsLabel(appointment) ? ` · ${visitPartsLabel(appointment)}` : ""}`),
  );
  for (const note of timeNotes(appointment)) main.append(el("div", "booking-unusual", note));
  if (appointment.requestedStart && status === "booked") main.append(el("div", "booking-unusual", `Requested start: ${formatTime(appointment.requestedStart)} (needs approval)`));
  main.append(el("span", `slot-chip chip-${status}`, status === "rebooking" ? "Booking cancelled, open to rebook" : STATUS_TEXT[status]));
  if (appointment.bookedByName) main.append(el("div", "muted", `Booked by ${appointment.bookedByName}`));
  const actions = el("div", "booking-actions");
  const open = el("button", "secondary small", isReviewer() && status === "booked" ? "Confirm…" : "Open");
  open.type = "button";
  open.addEventListener("click", () => openLabCalendarDialog(iso, appointment));
  actions.append(open);
  if (!isReviewer() && status === "booked") actions.append(bookingEmailLink(iso, appointment));
  card.append(main, actions);
  return card;
}

// Under the Lab Calendar, reviewers follow up bookings and bookers see the ones they've made. Booking itself is on the
// calendar.
function renderBookingPage() {
  if (!isBooker()) return;
  const all = bookedVisits();
  const filters = isReviewer()
    ? [["waiting", "Waiting for Confirmation", (item) => visitStatus(item.appointment) === "booked"],
      ["confirmed", "Confirmed", (item) => visitStatus(item.appointment) === "confirmed"],
      ["cancelled", "Cancelled Bookings", (item) => item.appointment.booking === "rebooking"]]
    : [["mine", "My Bookings", (item) => item.appointment.bookedBy === me.email]];
  if (!filters.some(([key]) => key === bookingFilter)) bookingFilter = filters[0][0];
  document.getElementById("booking-intro").textContent = isReviewer()
    ? "Bookings waiting for you to confirm, and the ones already confirmed. Confirming records the scan time; then staff the visit."
    : "The bookings you've made. Book participants into open slots on the calendar above.";
  document.getElementById("booking-filter").replaceChildren(...filters.map(([key, label, test]) => {
    const button = el("button", "pill-tab");
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(key === bookingFilter));
    button.append(label, el("span", "pill-count", String(all.filter(test).length)));
    button.addEventListener("click", () => {
      bookingFilter = key;
      setBookingStatus("");
      renderBookingPage();
    });
    return button;
  }));
  const [, , test] = filters.find(([key]) => key === bookingFilter);
  const shown = all.filter(test);
  document.getElementById("booking-list").replaceChildren(...(shown.length
    ? shown.map(({ iso, appointment }) => bookingCard(iso, appointment))
    : [el("p", "muted empty-note", isReviewer() ? "Nothing here right now." : "You haven't booked anyone yet. Open slots are on the calendar above.")]));
}

const VIEW_TEXT = {
  appointments: ["Lab Calendar", ""],
  mine: ["My Availability", "Blocks are times you can't be in the lab. Drag across empty space to add one, or click or drag a block to change it."],
  unavailability: ["When Lab Members Are Unavailable", "Times people can't be in the lab. Drag across empty space to add one, or click or drag a block to change it."],
  availability: ["When Lab Members Are Available", "Free time between 8 AM and 6 PM. Click a block to see someone's training."],
  checker: ["Availability Checker", "Who's free at any time. Test a time range as a visit to see whether it could be staffed."],
};

// The Lab Calendar's hint: a key to its colors, and one line on what you can do.
function appointmentsHint() {
  const legend = el("span", "calendar-legend");
  for (const [className, text] of [["visit-open", "Open slot"], ["visit-booked", "Booked"], ["visit-confirmed", "Scheduled"]]) {
    const item = el("span", "legend-item");
    item.append(el("span", `legend-swatch ${className}`), text);
    legend.append(item);
  }
  const tip = isReviewer()
    ? "Click a visit to book, confirm or staff it. Drag it to move it, or drag its edge to change its times."
    : isBooker() ? "Click an open slot to book it." : "";
  return tip ? [legend, el("span", "calendar-tip", tip)] : [legend];
}

function setCalendarView(view) {
  calendarView = view;
  const checker = isCheckerView();
  // The Availability Checker replaces the week with its own form.
  document.getElementById("calendar-body").hidden = checker;
  document.getElementById("availability-checker").hidden = !checker;
  const [scope, hint] = VIEW_TEXT[view] || VIEW_TEXT.appointments;
  document.getElementById("calendar-scope").textContent = view === "mine" && enteringForOther() ? `${nameFor(targetEmail())}'s Availability` : scope;
  const hintEl = document.getElementById("calendar-hint");
  if (view === "appointments") hintEl.replaceChildren(...appointmentsHint());
  else hintEl.textContent = hint;
  setCalendarStatus("");
  renderStaffingTools();
  renderFilters();
  renderWeek();
  renderMiniMonth();
}

// The week calendar is one block of the page, moved into whichever page shows it.
function mountCalendar(homeId) {
  const home = document.getElementById(homeId);
  const module = document.getElementById("calendar-module");
  if (module.parentNode !== home) home.append(module);
}

// Administrative Schedules: Team availability (unavailable or available times), Staffing, or the Availability Checker.
function setAdminView(view, { keepSelection = false } = {}) {
  if (view === "team" && !keepSelection) {
    teamShown = new Set();
    availabilityRoles = new Set();
  }
  adminView = view;
  for (const button of document.querySelectorAll("[data-admin]")) button.setAttribute("aria-selected", String(button.dataset.admin === view));
  document.getElementById("team-toggle").hidden = view !== "team";
  for (const button of document.querySelectorAll("[data-team]")) button.setAttribute("aria-pressed", String(button.dataset.team === teamView));
  mountCalendar("admin-home");
  setCalendarView(view === "team" ? teamView : view);
}

function renderMiniMonth() {
  miniLabelEl.textContent = `${MONTH_NAMES[miniMonth]} ${miniYear}`;
  const today = startOfDay(new Date());
  const weekStart = startOfWeek(selected);
  const weekEnd = addDays(weekStart, 6);
  const gridStart = startOfWeek(new Date(miniYear, miniMonth, 1));

  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = addDays(gridStart, index);
    const cell = el("button", "mini-date", String(date.getDate()));
    cell.type = "button";
    if (date.getMonth() !== miniMonth) cell.classList.add("outside");
    if (date >= weekStart && date <= weekEnd) cell.classList.add("in-week");
    if (shownAsDayOff(dateToIso(date))) cell.classList.add("day-off");
    if (sameDay(date, today)) cell.classList.add("today");
    cell.setAttribute("aria-label", date.toDateString());
    cell.addEventListener("click", () => goTo(date));
    return cell;
  });
  miniGridEl.replaceChildren(...WEEK_HEADERS.map((header) => el("div", "week-header", header)), ...cells);
}

function goTo(date) {
  selected = startOfDay(date);
  miniYear = selected.getFullYear();
  miniMonth = selected.getMonth();
  renderWeek();
  renderMiniMonth();
}

function shiftMiniMonth(months) {
  const target = new Date(miniYear, miniMonth + months, 1);
  miniYear = target.getFullYear();
  miniMonth = target.getMonth();
  renderMiniMonth();
}

function render() {
  renderFilters();
  renderWeek();
  renderMiniMonth();
  renderSemesterOptions();
  renderActingFor();
  renderMyEntries();
  if (activeTab === "ooo") renderMyRequests();
  updateRequestBadges();
  renderReviewList();
  renderMemberList();
  renderMySettings();
  renderBookingPage();
  renderAvailabilityCheck();
  renderDirectory();
}

// --- Reading an uploaded schedule ---

function loadLibrary({ src, integrity }) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.integrity = integrity;
    script.crossOrigin = "anonymous";
    script.onload = resolve;
    script.onerror = () => reject(new Error("couldn't download the file reader; check your connection"));
    document.head.append(script);
  });
}

async function ocrCanvases(canvases) {
  if (!window.Tesseract) await loadLibrary(LIBRARIES.ocr);
  setStatus("Getting the text reader ready (the first time can take a minute)...");
  const worker = await Tesseract.createWorker("eng", 1, {
    logger: (progress) => {
      if (progress.status === "recognizing text") setStatus(`Reading text... ${Math.round(progress.progress * 100)}%`);
    },
  });
  try {
    const lines = [];
    for (const canvas of canvases) {
      const { data } = await worker.recognize(canvas);
      for (const line of data.lines) {
        lines.push({ words: line.words.map((word) => ({ text: word.text, x0: word.bbox.x0, x1: word.bbox.x1 })) });
      }
    }
    return lines;
  } finally {
    await worker.terminate();
  }
}

async function linesFromImage(file) {
  const image = await createImageBitmap(file);
  // Screenshots often have small text, and OCR reads it much better enlarged.
  const scale = Math.max(1, Math.min(2, 2400 / image.width));
  const canvas = document.createElement("canvas");
  canvas.width = image.width * scale;
  canvas.height = image.height * scale;
  canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
  return ocrCanvases([canvas]);
}

async function linesFromPdf(file) {
  if (!window.pdfjsLib) await loadLibrary(LIBRARIES.pdf);
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;

  const lines = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const { items } = await page.getTextContent();
    const rows = [];
    for (const item of items) {
      const text = item.str.trim();
      if (!text) continue;
      const y = item.transform[5];
      let row = rows.find((candidate) => Math.abs(candidate.y - y) < 3);
      if (!row) {
        row = { y, words: [] };
        rows.push(row);
      }
      row.words.push({ text, x0: item.transform[4], x1: item.transform[4] + item.width });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const row of rows) {
      row.words.sort((a, b) => a.x0 - b.x0);
      lines.push({ words: row.words });
    }
  }
  const characters = lines.reduce((total, line) =>
    total + line.words.reduce((sum, word) => sum + word.text.length, 0), 0);
  if (characters >= 20) return lines;

  // A scanned PDF has no text inside it, so read the page images instead.
  const canvases = [];
  for (let number = 1; number <= Math.min(pdf.numPages, OCR_PAGE_LIMIT); number++) {
    const page = await pdf.getPage(number);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    canvases.push(canvas);
  }
  return ocrCanvases(canvases);
}

function addRow(container, { days = [], start = "", end = "" } = {}) {
  const row = el("div", "row");
  const dayPicker = daysPicker(days).node;
  const startInput = el("input");
  startInput.type = "time";
  startInput.value = start;
  startInput.setAttribute("aria-label", "Start time");
  const endInput = el("input");
  endInput.type = "time";
  endInput.value = end;
  endInput.setAttribute("aria-label", "End time");
  const remove = el("button", "link-button", "Remove");
  remove.type = "button";
  remove.addEventListener("click", () => row.remove());
  row.append(dayPicker, startInput, el("span", "muted", "to"), endInput, remove);
  container.append(row);
}

function openSemesters() {
  const today = dateToIso(new Date());
  return semesters.filter((semester) => semester.classesEnd >= today);
}

function selectedSemester() {
  return semesters.find((semester) => semester.id === semesterEl.value);
}

function renderSemesterOptions() {
  const current = semesterEl.value;
  semesterEl.replaceChildren(...openSemesters().map((semester) => {
    const option = el("option", "", semester.name);
    option.value = semester.id;
    return option;
  }));
  if (current) semesterEl.value = current;
  if (semesterEl.value && !classFromEl.value) applySemesterDates();
  renderNoClasses();
}

function noClassesIn(email) {
  return (noClasses.find((item) => item.email === email) || { semesters: [] }).semesters;
}

// Someone with no classes in a semester says so here, and isn't reminded to add a class schedule for it.
// A reviewer entering times for someone can say it for them.
function renderNoClasses() {
  const box = document.getElementById("no-classes");
  const semester = selectedSemester();
  if (!me || !semester) {
    box.replaceChildren();
    return;
  }
  const owner = targetEmail();
  const marked = noClassesIn(owner).includes(semester.id);
  const whose = enteringForOther() ? `${nameFor(owner)} has` : "You have";
  const button = el("button", marked ? "link-button" : "secondary small", marked ? "Undo" : `I have no classes in ${semester.name}`);
  button.type = "button";
  if (enteringForOther() && !marked) button.textContent = `${nameFor(owner)} has no classes in ${semester.name}`;
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const current = noClassesIn(owner);
      const next = marked ? current.filter((id) => id !== semester.id) : [...current, semester.id];
      await Store.saveNoClasses(owner, next);
      noClasses = [...noClasses.filter((item) => item.email !== owner), { email: owner, semesters: next }];
      renderNoClasses();
      setStatus(marked ? `Undone. Add the ${semester.name} class schedule above when you have it.` : `Saved: no classes in ${semester.name}, so no more reminders for it.`);
    } catch (error) {
      setStatus(friendlyError(error), !error.calledOff);
    } finally {
      button.disabled = false;
    }
  });
  box.classList.toggle("marked", marked);
  box.replaceChildren(...(marked
    ? [el("span", "", `${whose} no classes in ${semester.name}, so there won't be any reminders for it.`), button]
    : [el("span", "muted", `Not taking classes in ${semester.name}?`), button]));
}

function isScheduleChange() {
  return document.getElementById("mode-changed").checked;
}

// New schedules cover the whole semester; a change starts today, or on the first day of a later semester.
function applySemesterDates() {
  const semester = selectedSemester();
  if (!semester) return;
  const today = dateToIso(new Date());
  classFromEl.min = classToEl.min = semester.classesBegin;
  classFromEl.max = classToEl.max = semester.classesEnd;
  classFromEl.value = isScheduleChange() && today > semester.classesBegin ? today : semester.classesBegin;
  classToEl.value = semester.classesEnd;
  document.getElementById("from-label").textContent = isScheduleChange() ? "New schedule starts" : "First day of classes";
}

async function handleFile(file) {
  rowsEl.replaceChildren();
  reviewEl.hidden = true;
  updateSaveVisibility();
  setStatus(`Reading ${file.name}...`);
  try {
    const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
    const lines = isPdf ? await linesFromPdf(file) : await linesFromImage(file);
    const rows = parseScheduleLines(lines);
    if (rows.length) rows.forEach((row) => addRow(rowsEl, row));
    else addRow(rowsEl);

    let semesterNote = "";
    let problem = false;
    const detected = detectSemester(lines);
    if (detected && detected !== semesterEl.value) {
      const match = openSemesters().find((semester) => semester.id === detected);
      if (match) {
        semesterEl.value = detected;
        applySemesterDates();
        semesterNote = ` Your file says ${match.name}, so that semester is now selected.`;
      } else {
        semesterNote = ` Your file appears to be for ${detected.replace("-", " ")}, which isn't available here. Please check that it's the right file and semester.`;
        problem = true;
      }
    }

    const missingDays = rows.filter((row) => !row.days.length).length;
    if (!rows.length) {
      setStatus(`Couldn't find any class times in that file, so please enter them below.${semesterNote}`, true);
    } else if (missingDays) {
      setStatus(`Found ${rows.length} class times, but ${missingDays} need days chosen. Please check them all below.${semesterNote}`, true);
    } else {
      setStatus(`Found ${rows.length} class times. Please check them against your schedule.${semesterNote}`, problem);
    }
  } catch (error) {
    addRow(rowsEl);
    setStatus(`Couldn't read that file (${error.message}). You can enter your times below.`, true);
  }
  reviewEl.hidden = false;
  updateSaveVisibility();
}

// --- Saving ---

function readRows(container) {
  return [...container.querySelectorAll(".row")].map((row) => {
    const [startInput, endInput] = row.querySelectorAll('input[type="time"]');
    return {
      days: [...row.querySelectorAll('input[type="checkbox"]:checked')].map((box) => box.value),
      start: startInput.value,
      end: endInput.value,
    };
  });
}

function checkRows(rows) {
  if (!rows.length) throw new Error("Please add at least one time.");
  if (rows.some((row) => !row.days.length)) throw new Error("Each time needs at least one day.");
  if (rows.some((row) => !validTime(row.start) || !validTime(row.end) || row.end <= row.start)) {
    throw new Error("Each time needs a start and an end, with the end after the start.");
  }
}

function readClassForm() {
  const semester = selectedSemester();
  if (!semester) throw new Error("Please choose a semester.");
  const rows = readRows(rowsEl);
  checkRows(rows);
  const from = classFromEl.value;
  const to = classToEl.value;
  if (!from || !to || to < from || from < semester.classesBegin || to > semester.classesEnd) {
    throw new Error(`Dates must fall within ${semester.name} classes: ${formatIso(semester.classesBegin)} to ${formatIso(semester.classesEnd)}.`);
  }
  return { semester: semester.id, from, to, rows };
}

function readConflictForm() {
  const rows = readRows(conflictRowsEl);
  checkRows(rows);
  const from = document.getElementById("conflict-from").value;
  const to = document.getElementById("conflict-to").value;
  if (!from) throw new Error("Please choose when this conflict starts.");
  if (to && to < from) throw new Error("The end date must be on or after the start date.");
  const note = document.getElementById("conflict-note").value.trim();
  if (!note) throw new Error("Please add Notes/Reason.");
  return { from, to, rows, note, often: conflictFrequency.read() };
}

function readTimeOffForm() {
  const from = document.getElementById("ooo-from").value;
  const to = document.getElementById("ooo-to").value;
  const start = document.getElementById("ooo-start").value;
  const end = document.getElementById("ooo-end").value;
  if (!from || !to || to < from) throw new Error("Please choose a first and last day off.");
  const form = { from, to, note: document.getElementById("ooo-note").value.trim() };
  if (!form.note) throw new Error("Please add Notes/Reason.");
  if (!start && !end) return form;
  if (from !== to) throw new Error("Times can only be set when the first and last day are the same. Leave them empty for whole days.");
  if (!validTime(start) || !validTime(end) || end <= start) throw new Error("The end time must be after the start time.");
  return { ...form, start, end };
}

function withoutId({ id, ...data }) {
  return data;
}

// A new class schedule replaces this person's classes for its dates only, so anything earlier in the semester stays as it was.
function planClassChange(existing, ownerEmail, { semester, from, to, rows }) {
  const plan = { creates: [], updates: [], deletes: [] };
  for (const block of existing) {
    if (block.type !== "class" || block.to < from || block.from > to) continue;
    const data = withoutId(block);
    const head = block.from < from ? { ...data, to: shiftIso(from, -1) } : null;
    const tail = block.to > to ? { ...data, from: shiftIso(to, 1) } : null;
    if (head) plan.updates.push({ id: block.id, data: head });
    if (tail && head) plan.creates.push(tail);
    if (tail && !head) plan.updates.push({ id: block.id, data: tail });
    if (!head && !tail) plan.deletes.push(block.id);
  }
  for (const row of rows) plan.creates.push({ ownerEmail, type: "class", semester, ...row, from, to });
  return plan;
}

function conflictDocs(ownerEmail, { from, to, rows, note, often = {} }) {
  return rows.map((row) => ({
    ownerEmail,
    type: "conflict",
    ...row,
    ...often,
    from,
    ...(to ? { to } : {}),
    ...(note ? { note } : {}),
  }));
}

function timeOffDoc(ownerEmail, { from, to, note, start, end }) {
  return { ownerEmail, from, to, status: "pending", ...(start ? { start, end } : {}), ...(note ? { note } : {}) };
}

// Time off a reviewer enters for someone else counts as approved as soon as it's saved.
// Grad Students/Post-Docs approve their own time off as they save it.
function timeOffFor(ownerEmail, form) {
  const doc = timeOffDoc(ownerEmail, form);
  if (ownerEmail === me.email && !isGrad()) return doc;
  return { ...doc, status: "approved", reviewedBy: me.email, reviewedAt: dateToIso(new Date()) };
}

async function saveTimeOffFor(ownerEmail, id, form) {
  const doc = timeOffFor(ownerEmail, form);
  if (ownerEmail !== me.email) {
    await Store.saveTimeOff(id, doc);
    return "Saved.";
  }
  if (isGrad()) {
    const noticeId = Store.newId("notices");
    await confirmEmails("Save Time Off", [updatesGroup(noticeId)]);
    await Store.saveTimeOff(id, doc);
    await leaveNotice("timeOff", `Time off: ${describeTimeOff(doc)}`, noticeId);
    return "Saved. Reviewers have been told about your time off.";
  }
  // A request already waiting for review was emailed when it was sent, so changing it isn't emailed again.
  const requestId = id || Store.newId("timeOff");
  const before = timeOff.find((request) => request.id === id);
  await confirmEmails("Request Time Off", [requestsGroup(`timeOff/${requestId}`, !before || before.status !== "pending")]);
  await Store.saveTimeOff(requestId, doc);
  return "Sent for review. It will appear on the calendar once it's approved.";
}

// Lab managers are emailed about requests waiting for review, and about changes Grad Students/Post-Docs save.
function requestsGroup(ref, emailed = true) {
  return { kind: "requests", ref, label: "Lab managers", recipients: emailed ? reviewersFor("requests", me.email) : [] };
}

function updatesGroup(noticeId) {
  return { kind: "updates", ref: `notices/${noticeId}`, label: "Lab managers", recipients: reviewersFor("updates", me.email) };
}

function describeEntry(block) {
  const dates = block.to ? `${formatIso(block.from)} – ${formatIso(block.to)}` : `from ${formatIso(block.from)}, no end date`;
  const label = block.type === "class" ? "Unavailable for class" : `Unavailable, standing conflict${block.note ? ` (${block.note})` : ""}`;
  const skipped = (block.skipDates || []).length ? `, except ${block.skipDates.map(formatIso).join(", ")}` : "";
  const often = block.type === "conflict" && block.repeat ? `, ${describeFrequency(block)}` : "";
  return `${label}: ${block.days.join(", ")}${often}, ${formatTime(block.start)} – ${formatTime(block.end)}, ${dates}${skipped}`;
}

function describeTimeOff(request) {
  const dates = request.from === request.to ? formatIso(request.from) : `${formatIso(request.from)} – ${formatIso(request.to)}`;
  const hours = request.start ? `, ${formatTime(request.start)} – ${formatTime(request.end)}` : "";
  return `${dates}${hours}${request.note ? ` (${request.note})` : ""}`;
}

const STATUS_LABELS = { pending: "Waiting for review", approved: "Approved", declined: "Declined" };

function setRows(container, rows) {
  container.replaceChildren();
  rows.forEach((row) => addRow(container, row));
}

function startEditing(collection, entry) {
  editing = { collection, id: entry.id };
  showPage("update");
  if (collection === "timeOff") {
    showTab("ooo");
    document.getElementById("ooo-from").value = entry.from;
    document.getElementById("ooo-to").value = entry.to;
    document.getElementById("ooo-note").value = entry.note || "";
    document.getElementById("ooo-start").value = entry.start || "";
    document.getElementById("ooo-end").value = entry.end || "";
  } else if (entry.type === "conflict") {
    showTab("conflict");
    setRows(conflictRowsEl, [entry]);
    document.getElementById("conflict-from").value = entry.from;
    document.getElementById("conflict-to").value = entry.to || "";
    document.getElementById("conflict-note").value = entry.note || "";
    conflictFrequency.set(entry);
  } else {
    showTab("class");
    setRows(rowsEl, [entry]);
    semesterEl.value = entry.semester;
    applySemesterDates();
    classFromEl.value = entry.from;
    classToEl.value = entry.to;
    reviewEl.hidden = false;
  }
  updateEditingBanner();
  updateSaveVisibility();
}

function updateEditingBanner() {
  document.getElementById("editing-banner").hidden = !editing;
  document.getElementById("mode-fieldset").hidden = Boolean(editing);
  document.getElementById("editing-text").textContent = editing && editing.collection === "timeOff" && !enteringForOther() && ownTimeOffNeedsReview()
    ? "You're editing a request. Saving sends it back for review, and it won't count as approved until it's reviewed again."
    : enteringForOther()
      ? `You're editing ${nameFor(targetEmail())}'s saved entry. Changes save straight away.`
      : isReviewer()
      ? "You're editing a saved entry."
      : isGrad()
      ? "You're editing a saved entry. Changes save straight away, and reviewers are emailed about them."
      : "You're editing a saved entry. Saving sends the change to a reviewer, and your current times stay in place until it's approved.";
}

function actionButton(text, action) {
  const button = el("button", "link-button", text);
  button.type = "button";
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await action();
    } catch (error) {
      setStatus(friendlyError(error), !error.calledOff);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function personHeader(person) {
  const header = el("div", "person");
  const initials = person.name.split(/\s+/).filter(Boolean).map((word) => word[0]).join("").slice(0, 2).toUpperCase();
  const avatar = el("span", "avatar", initials || "?");
  if (person.color) avatar.style.setProperty("--member", person.color);
  avatar.setAttribute("aria-hidden", "true");
  const name = el("div", "person-name", person.name);
  if (person.role) name.append(el("span", `role-badge role-${person.role === "member" ? "ra" : person.role}`, titleOf(person)));
  if (me && person.email === me.email) name.append(el("span", "role-badge you", "You"));
  const text = el("div", "person-text");
  text.append(name, el("div", "person-email", person.email));
  header.append(avatar, text);
  return header;
}

function personFor(email) {
  return members.find((member) => member.email === email) || { name: email, email };
}

function entryRow(text, ...buttons) {
  const row = el("div", "my-entry");
  const actions = el("div", "entry-actions");
  actions.append(...buttons);
  row.append(el("div", "", text), actions);
  return row;
}

function pendingEntryIds() {
  const ids = new Set();
  for (const request of changeRequests.filter((item) => item.status === "pending")) {
    for (const update of request.plan.updates) ids.add(update.id);
    for (const id of request.plan.deletes) ids.add(id);
  }
  return ids;
}

// Members can add entries straight away, but changing or removing a saved one needs a reviewer's approval.
function leaveNotice(kind, summary, id) {
  return Store.createNotice({ ownerEmail: me.email, kind, summary, createdAt: new Date().toISOString() }, id);
}

async function proposeChange(plan, summary) {
  const full = { creates: [], updates: [], deletes: [], ...plan };
  const changesSaved = full.updates.length || full.deletes.length;
  if (isReviewer() || !changesSaved) {
    await Store.applyClassPlan(full);
    // An RA adding class times (with nothing to review) still lets the lab managers know.
    if (changesNeedReview() && full.creates.some((entry) => entry.type === "class")) {
      await leaveNotice("schedule", summary || `New class times: ${full.creates.map(describeEntry).join("; ")}`);
      return "Saved. The lab managers have been told.";
    }
    return "Saved.";
  }
  if (isGrad()) {
    const noticeId = Store.newId("notices");
    await confirmEmails("Save Change", [updatesGroup(noticeId)]);
    await Store.applyClassPlan(full);
    await leaveNotice("change", summary, noticeId);
    return "Saved. Reviewers have been told about the change.";
  }
  const requestId = Store.newId("changeRequests");
  await confirmEmails("Send Change for Review", [requestsGroup(`changeRequests/${requestId}`)]);
  await Store.createChangeRequest({ ownerEmail: me.email, status: "pending", summary, plan: full, createdAt: dateToIso(new Date()) }, requestId);
  return "Sent for review. Your saved times stay as they are until a reviewer approves the change.";
}

function renderMyEntries() {
  const listEl = document.getElementById("my-entries");
  if (!me) return;
  const owner = targetEmail();
  const mine = availability.filter((block) => block.ownerEmail === owner);
  const requests = timeOff.filter((request) => request.ownerEmail === owner);
  const changes = changeRequests.filter((request) => request.ownerEmail === owner && request.status !== "approved");
  const waiting = pendingEntryIds();
  const rows = [];
  for (const block of mine) {
    const row = entryRow(
      describeEntry(block),
      actionButton("Edit", async () => startEditing("availability", block)),
      actionButton("Remove", async () => {
        const message = await proposeChange({ deletes: [block.id] }, `Remove "${describeEntry(block)}"`);
        await refresh();
        setStatus(message === "Saved." ? "Removed." : message);
      }),
    );
    if (waiting.has(block.id)) row.firstChild.append(el("div", "status-badge status-pending", "Change waiting for review"));
    rows.push(row);
  }
  for (const request of changes) {
    const row = entryRow(
      `Requested change: ${request.summary}`,
      actionButton(request.status === "pending" ? "Cancel request" : "Dismiss", async () => {
        await Store.deleteChangeRequest(request.id);
        await refresh();
        setStatus(request.status === "pending" ? "Request cancelled." : "Dismissed.");
      }),
    );
    row.firstChild.append(el("div", `status-badge status-${request.status}`, STATUS_LABELS[request.status]));
    if (request.reviewNote) row.firstChild.append(el("div", "muted", `Reviewer's note: ${request.reviewNote}`));
    rows.push(row);
  }
  for (const request of requests) {
    const row = entryRow(
      `Time off (${request.start ? "unavailable" : "unavailable all day"}): ${describeTimeOff(request)}`,
      actionButton("Edit", async () => startEditing("timeOff", request)),
      actionButton("Cancel request", async () => {
        await Store.deleteTimeOff(request.id);
        await refresh();
        setStatus("Request cancelled.");
      }),
    );
    const status = el("div", `status-badge status-${request.status}`, STATUS_LABELS[request.status]);
    row.firstChild.append(status);
    if (request.reviewNote) row.firstChild.append(el("div", "muted", `Reviewer's note: ${request.reviewNote}`));
    rows.push(row);
  }
  listEl.replaceChildren(...(rows.length ? rows : [el("p", "muted", enteringForOther() ? `No unavailable times have been added for ${nameFor(owner)} yet.` : "You haven't added any times you're unavailable yet.")]));
}

// --- Your requests ---
// Time off requests and schedule changes you've sent, waiting or decided. Ones decided since you last opened Request
// Time Off are counted in a red badge. What you've seen is remembered in this browser only.

function myRequests() {
  const owner = me.email;
  const list = [
    ...timeOff.filter((request) => request.ownerEmail === owner && (request.status === "pending" || request.reviewedBy !== owner))
      .map((request) => ({ key: `timeOff/${request.id}`, kind: "Time off", text: describeTimeOff(request), request })),
    ...changeRequests.filter((request) => request.ownerEmail === owner)
      .map((request) => ({ key: `changeRequests/${request.id}`, kind: "Schedule change", text: request.summary, request })),
  ];
  const order = { pending: 0, approved: 1, declined: 1 };
  return list.sort((a, b) => order[a.request.status] - order[b.request.status] || String(b.request.reviewedAt || b.request.createdAt || b.request.from || "").localeCompare(String(a.request.reviewedAt || a.request.createdAt || a.request.from || "")));
}

// --- Per-person settings ---
// Which decided requests you've seen or cleared are kept in the database (userPrefs/<your email>), so they follow you
// to any computer. Ones saved in this browser before that are picked up the first time.
const PREF_KEYS = { seenDecisions: "lcl-seen-decisions", clearedMine: "lcl-cleared-mine", clearedReview: "lcl-cleared-review" };

function readPref(key) {
  if (prefs && Array.isArray(prefs[key])) return prefs[key];
  try {
    const saved = localStorage.getItem(`${PREF_KEYS[key]}:${me.email}`);
    return saved === null ? null : JSON.parse(saved);
  } catch (error) {
    return null;
  }
}

function writePref(key, value) {
  prefs = { ...(prefs || {}), [key]: value };
  Store.savePrefs(me.email, { [key]: value }).catch(() => {
    // Not saved this time; it's saved again with the next change.
  });
}

// What's been seen, as "key:status". The first time, everything already decided counts as seen, so nobody starts with
// a badge for old requests.
function seenDecisions() {
  const saved = readPref("seenDecisions");
  if (saved) return new Set(saved);
  const decided = myRequests().filter((item) => item.request.status !== "pending").map((item) => `${item.key}:${item.request.status}`);
  writePref("seenDecisions", decided);
  return new Set(decided);
}

function unseenDecisions() {
  const seen = seenDecisions();
  const cleared = clearedIds("mine");
  return myRequests().filter((item) => item.request.status !== "pending" && !seen.has(`${item.key}:${item.request.status}`)
    && !isCleared(item.key, item.request, cleared));
}

// --- Clearing decided requests ---
// Approved and declined requests can be cleared from view, and clear themselves 30 days after they're decided.
// What's cleared is remembered per person (see readPref), and a request whose decision changes comes back.
const CLEAR_AFTER_DAYS = 30;
const showCleared = { mine: false, review: false };

function clearedKey(list) {
  return list === "mine" ? "clearedMine" : "clearedReview";
}

function clearedIds(list) {
  return new Set(readPref(clearedKey(list)) || []);
}

function decidedLongAgo(request) {
  return Boolean(request.reviewedAt)
    && String(request.reviewedAt).slice(0, 10) <= dateToIso(addDays(startOfDay(new Date()), -CLEAR_AFTER_DAYS));
}

function isCleared(key, request, ids) {
  return request.status !== "pending" && (ids.has(`${key}:${request.status}`) || decidedLongAgo(request));
}

// Requests decided over 30 days ago are dropped from what's saved, since they're cleared anyway.
function saveCleared(list, items, cleared) {
  const ids = clearedIds(list);
  for (const { key, request } of items) {
    if (cleared) ids.add(`${key}:${request.status}`);
    else ids.delete(`${key}:${request.status}`);
  }
  writePref(clearedKey(list), [...ids]);
}

function clearButton(list, items, text, after) {
  return actionButton(text, async () => {
    saveCleared(list, items, text !== "Restore");
    after();
  });
}

// "Show cleared (3)" or "Hide cleared", with a reminder that they clear themselves.
function clearedBar(list, clearable, clearedCount, clearAllText, after) {
  const bar = el("div", "cleared-bar");
  if (clearable.length) bar.append(clearButton(list, clearable, clearAllText, after));
  if (clearedCount) {
    const toggle = el("button", "link-button", showCleared[list] ? "Hide cleared" : `Show cleared (${clearedCount})`);
    toggle.type = "button";
    toggle.addEventListener("click", () => {
      showCleared[list] = !showCleared[list];
      after();
    });
    bar.append(toggle);
  }
  bar.append(el("span", "muted", `Approved and declined requests clear themselves after ${CLEAR_AFTER_DAYS} days.`));
  return bar;
}

function markRequestsSeen() {
  const decided = myRequests().filter((item) => item.request.status !== "pending").map((item) => `${item.key}:${item.request.status}`);
  if (decided.join("|") !== [...seenDecisions()].join("|")) writePref("seenDecisions", decided);
  updateRequestBadges(0);
}

function updateRequestBadges(count = unseenDecisions().length) {
  for (const id of ["ooo-badge", "schedules-badge", "update-menu-badge"]) {
    const badge = document.getElementById(id);
    badge.hidden = count === 0;
    badge.textContent = count > 99 ? "99+" : String(count);
  }
}

function renderMyRequests() {
  const holder = document.getElementById("my-requests");
  if (!me) return;
  const unseen = new Set(unseenDecisions().map((item) => item.key));
  const all = myRequests();
  const ids = clearedIds("mine");
  const cleared = all.filter((item) => isCleared(item.key, item.request, ids));
  const items = showCleared.mine ? all : all.filter((item) => !cleared.includes(item));
  const after = () => {
    renderMyRequests();
    updateRequestBadges();
  };
  const nodes = [el("h3", "", "Your Requests")];
  const clearable = items.filter((item) => item.request.status !== "pending" && !cleared.includes(item));
  if (clearable.length || cleared.length) nodes.push(clearedBar("mine", clearable, cleared.length, "Clear all decided", after));
  if (!all.length) nodes.push(el("p", "muted", "You haven't sent any requests yet."));
  else if (!items.length) nodes.push(el("p", "muted", "Nothing waiting, and your decided requests are cleared."));
  for (const item of items) {
    const { key, kind, text, request } = item;
    const isClearedItem = cleared.includes(item);
    const row = el("div", `request-item request-${request.status}${unseen.has(key) ? " is-new" : ""}${isClearedItem ? " is-cleared" : ""}`);
    const head = el("div", "request-item-head");
    head.append(el("span", `status-badge status-${request.status}`, STATUS_LABELS[request.status]), el("strong", "", kind));
    if (unseen.has(key)) head.append(el("span", "request-new", "New"));
    if (request.status !== "pending" && !(isClearedItem && decidedLongAgo(request))) {
      const button = clearButton("mine", [item], isClearedItem ? "Restore" : "Clear", after);
      button.classList.add("request-clear");
      head.append(button);
    }
    row.append(head, el("div", "", text));
    if (request.status !== "pending" && request.reviewedBy) {
      row.append(el("div", "muted request-by", `${STATUS_LABELS[request.status]} by ${nameFor(request.reviewedBy)}${request.reviewedAt ? ` on ${formatIso(String(request.reviewedAt).slice(0, 10))}` : ""}`));
    }
    if (request.reviewNote) {
      const note = el("div", "request-note");
      note.append(el("strong", "", `Note from ${request.reviewedBy ? nameFor(request.reviewedBy) : "the lab manager"}: `), request.reviewNote);
      row.append(note);
    }
    nodes.push(row);
  }
  holder.replaceChildren(...nodes);
}

function decide(request, status, note) {
  return Store.decideTimeOff(request.id, {
    status,
    reviewedBy: me.email,
    reviewedAt: dateToIso(new Date()),
    ...(note ? { reviewNote: note } : {}),
  });
}

function decision(status, note) {
  return { status, reviewedBy: me.email, reviewedAt: dateToIso(new Date()), ...(note ? { reviewNote: note } : {}) };
}

// Checks a requested change still matches what's saved and only touches the requester's own entries.
function checkedPlan(request) {
  const saved = new Map(availability.map((block) => [block.id, block]));
  const { creates, updates, deletes } = request.plan;
  for (const id of [...deletes, ...updates.map((update) => update.id)]) {
    const block = saved.get(id);
    if (!block) throw new Error("This change is out of date because the entry it changes no longer exists. Decline it and ask them to send it again.");
    if (block.ownerEmail !== request.ownerEmail) throw new Error("This change touches someone else's entry, so it can't be approved.");
  }
  const owned = (data) => ({ ...data, ownerEmail: request.ownerEmail });
  return {
    creates: creates.map(owned),
    updates: updates.map((update) => ({ id: update.id, data: owned(update.data) })),
    deletes,
  };
}

function reviewNoteInput(value) {
  const input = el("input", "review-note");
  input.type = "text";
  input.maxLength = 200;
  input.placeholder = "Note to them (optional)";
  input.setAttribute("aria-label", "Note for this request");
  input.value = value || "";
  return input;
}

const REVIEW_FILTERS = [["pending", "Pending"], ["approved", "Approved"], ["declined", "Declined"]];

function pendingRequestCount() {
  return timeOff.filter((request) => request.status === "pending").length
    + changeRequests.filter((request) => request.status === "pending").length;
}

// The red badges on Lab Management and Review requests, hidden when nothing is waiting. They use the live count from
// the database once it's known, so a request someone just sent shows without reloading.
function updateReviewBadges() {
  const count = livePending === null ? pendingRequestCount() : livePending;
  for (const id of ["manage-badge", "review-badge", "manage-menu-badge"]) {
    const badge = document.getElementById(id);
    badge.hidden = !isReviewer() || count === 0;
    badge.textContent = count > 99 ? "99+" : String(count);
  }
  document.getElementById("manage-button").setAttribute("aria-label", count ? `Lab Management, ${count} request${count === 1 ? "" : "s"} to review` : "Lab Management");
}

// Reviewers watch for requests coming in. When the count changes, the lists reload too.
function watchPendingRequests() {
  if (stopWatchingPending) stopWatchingPending();
  stopWatchingPending = null;
  livePending = null;
  if (!isReviewer() || !Store.watchPending) return;
  stopWatchingPending = Store.watchPending((count) => {
    livePending = count;
    updateReviewBadges();
    if (count !== pendingRequestCount()) {
      clearTimeout(pendingRefreshTimer);
      pendingRefreshTimer = setTimeout(() => refresh().catch(() => {}), 1000);
    }
  });
}

// Who decided a request, and when. Time off a Grad Student/Post-Doc saved themself didn't need review.
function decidedLine(request) {
  const who = nameFor(request.reviewedBy);
  const text = request.reviewedBy === request.ownerEmail
    ? `Saved by ${who}, no review needed`
    : `${STATUS_LABELS[request.status]} by ${who}`;
  const line = el("div", `decided-by decided-${request.status}`, `${text}${request.reviewedAt ? ` on ${formatIso(String(request.reviewedAt).slice(0, 10))}` : ""}`);
  if (request.reviewNote) line.append(el("span", "decided-note", ` · Note: ${request.reviewNote}`));
  return line;
}

function requestRow(text, request, buttons) {
  const row = entryRow(text, ...buttons);
  row.firstChild.append(el("div", `status-badge status-${request.status}`, STATUS_LABELS[request.status]));
  if (request.status !== "pending") row.firstChild.append(decidedLine(request));
  row.firstChild.prepend(personHeader(personFor(request.ownerEmail)));
  row.classList.add("request-row");
  return row;
}

// Whoever sent a request is emailed once it's first decided (when lab member emails are on).
function decisionGroup(request, collection) {
  return {
    kind: "reviewResult",
    ref: `${collection}/${request.id}`,
    label: "The person who sent it",
    recipients: request.status === "pending" && request.ownerEmail !== me.email ? [{ email: request.ownerEmail, name: nameFor(request.ownerEmail) }] : [],
    off: EMAIL_SWITCHES.labMembers ? "" : "Emails to lab members are switched off while the system is being set up, so nothing will actually be sent to them yet.",
  };
}

function changeRequestRow(request) {
  if (request.status !== "pending") return requestRow(`Schedule change: ${request.summary}`, request, []);
  const noteInput = reviewNoteInput("");
  return requestRow(`Schedule change: ${request.summary}`, request, [
    noteInput,
    actionButton("Approve", async () => {
      await confirmEmails("Approve Change", [decisionGroup(request, "changeRequests")]);
      await Store.approveChangeRequest(request.id, checkedPlan(request), decision("approved", noteInput.value.trim()));
      await refresh();
      setStatus(`Approved ${nameFor(request.ownerEmail)}'s change.`);
    }),
    actionButton("Decline", async () => {
      await confirmEmails("Decline Change", [decisionGroup(request, "changeRequests")]);
      await Store.decideChangeRequest(request.id, decision("declined", noteInput.value.trim()));
      await refresh();
      setStatus(`Declined ${nameFor(request.ownerEmail)}'s change.`);
    }),
  ]);
}

// Time off can be changed after it's decided, from approved to declined or back.
function timeOffRow(request) {
  const noteInput = reviewNoteInput(request.reviewNote);
  const decide = (status, text) => actionButton(text, async () => {
    await confirmEmails(`${text} Time Off`, [decisionGroup(request, "timeOff")]);
    await Store.decideTimeOff(request.id, decision(status, noteInput.value.trim()));
    await refresh();
    setStatus(`${status === "approved" ? "Approved" : "Declined"} ${nameFor(request.ownerEmail)}'s request.`);
  });
  const buttons = [noteInput];
  if (request.status !== "approved") buttons.push(decide("approved", "Approve"));
  if (request.status !== "declined") buttons.push(decide("declined", "Decline"));
  return requestRow(`Time off: ${describeTimeOff(request)}`, request, buttons);
}

function renderReviewList() {
  updateReviewBadges();
  if (!isReviewer()) return;
  const items = [
    ...changeRequests.map((request) => ({ key: `changeRequests/${request.id}`, request, row: changeRequestRow, when: String(request.createdAt || "").slice(0, 10) })),
    ...timeOff.map((request) => ({ key: `timeOff/${request.id}`, request, row: timeOffRow, when: request.from })),
  ];
  const ids = clearedIds("review");
  const cleared = new Set(items.filter((item) => isCleared(item.key, item.request, ids)));
  document.getElementById("review-filter").replaceChildren(...REVIEW_FILTERS.map(([key, label]) => {
    const button = el("button", "pill-tab");
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", String(key === reviewFilter));
    button.append(label, el("span", "pill-count", String(items.filter((item) => item.request.status === key && !cleared.has(item)).length)));
    button.addEventListener("click", () => {
      reviewFilter = key;
      renderReviewList();
    });
    return button;
  }));
  // Waiting requests come soonest first; decided ones most recently decided first.
  const inTab = items.filter((item) => item.request.status === reviewFilter);
  const clearedInTab = inTab.filter((item) => cleared.has(item));
  const shown = inTab.filter((item) => showCleared.review || !cleared.has(item)).sort((a, b) => (reviewFilter === "pending"
    ? a.when.localeCompare(b.when)
    : String(b.request.reviewedAt || "").localeCompare(String(a.request.reviewedAt || "")) || a.when.localeCompare(b.when)));
  const empty = { pending: "Nothing is waiting for review.", approved: "No approved requests to show.", declined: "No declined requests to show." };
  const nodes = shown.length ? shown.map((item) => reviewRow(item, cleared.has(item))) : [el("p", "muted empty-note", empty[reviewFilter])];
  if (reviewFilter !== "pending") {
    const clearable = shown.filter((item) => !cleared.has(item));
    nodes.unshift(clearedBar("review", clearable, clearedInTab.length, `Clear all ${reviewFilter}`, renderReviewList));
  }
  document.getElementById("review-list").replaceChildren(...nodes);
}

// A request in the review list. Decided ones can be cleared, and restored unless they cleared themselves.
function reviewRow(item, isClearedItem) {
  const row = item.row(item.request);
  if (item.request.status === "pending") return row;
  if (isClearedItem) row.classList.add("is-cleared");
  if (!(isClearedItem && decidedLongAgo(item.request))) {
    row.lastChild.append(clearButton("review", [item], isClearedItem ? "Restore" : "Clear", renderReviewList));
  }
  return row;
}

// With trackChanges, saved training is shown filled and anything changed since is marked unsaved,
// so it's clear when a save has gone through.
function skillPicker(selectedSkills, { trackChanges = false, onChange = () => {} } = {}) {
  const node = el("div", "skill-picker");
  const boxes = [];
  const markChange = (box, label) => {
    label.classList.toggle("unsaved", trackChanges && box.checked !== selectedSkills.includes(box.value));
    onChange(boxes.some((other) => other.checked !== selectedSkills.includes(other.value)));
  };
  // Within an exclusive group, such as the phlebotomy levels, ticking one unticks the others.
  const addGroup = (title, skills, exclusive = false) => {
    const group = el("div", "skill-group");
    group.append(el("span", "skill-group-label", title));
    const pills = el("div", "row-days");
    const groupBoxes = [];
    for (const skill of skills) {
      const label = el("label", "day-check");
      const box = el("input");
      box.type = "checkbox";
      box.value = skill;
      box.checked = selectedSkills.includes(skill);
      boxes.push(box);
      if (trackChanges) label.classList.add("saved-skill");
      box.addEventListener("change", () => {
        if (exclusive && box.checked) {
          for (const other of groupBoxes) {
            if (other.box === box || !other.box.checked) continue;
            other.box.checked = false;
            markChange(other.box, other.label);
          }
        }
        markChange(box, label);
      });
      groupBoxes.push({ box, label });
      label.append(box, skill);
      pills.append(label);
    }
    group.append(pills);
    node.append(group);
  };
  addGroup("Cleared for", SKILLS.filter((skill) => !PHLEBOTOMY_LEVELS.includes(skill)));
  addGroup("Phlebotomy level", PHLEBOTOMY_LEVELS, true);
  addGroup("Also trained in", SECONDARY_SKILLS);
  addGroup("Responsibilities", RESPONSIBILITIES);
  return { node, read: () => boxes.filter((box) => box.checked).map((box) => box.value) };
}

// Only the fields the database keeps for a person, so saving one setting never drops another.
function memberData(member, changes = {}) {
  return {
    name: member.name,
    role: member.role,
    skills: member.skills || [],
    ...(member.notify !== undefined ? { notify: member.notify } : {}),
    ...(member.emails ? { emails: member.emails } : {}),
    ...(member.title ? { title: member.title } : {}),
    ...(member.labManagement !== undefined ? { labManagement: member.labManagement } : {}),
    ...changes,
  };
}

// Each kind of reviewer email has its own switch, saved as soon as it's changed.
function emailSettings(self) {
  const wrapper = el("div", "notify-setting");
  wrapper.append(el("h3", "", "Email Alerts"));
  for (const { key, label: text, help } of REVIEWER_EMAILS) {
    const label = el("label", "check-field");
    const box = el("input");
    box.type = "checkbox";
    box.checked = wantsEmail(self, key);
    box.addEventListener("change", async () => {
      box.disabled = true;
      const emails = Object.fromEntries(REVIEWER_EMAILS.map((kind) => [kind.key, kind.key === key ? box.checked : wantsEmail(self, kind.key)]));
      try {
        await Store.saveMember(self.email, memberData(self, { emails }));
        await refresh();
        setStatus(box.checked ? `You'll get "${text}" emails.` : `You won't get "${text}" emails.`);
      } catch (error) {
        box.checked = !box.checked;
        setStatus(friendlyError(error), !error.calledOff);
      } finally {
        box.disabled = false;
      }
    });
    label.append(box, text);
    wrapper.append(label, el("p", "muted", help));
  }
  wrapper.append(el("p", "muted", "When you're staffing a visit, its calendar invite and updates come regardless, like everyone else's."));
  return wrapper;
}

// Someone's role, which is also their place in the lab directory (see ROLE_FOR_TITLE).
function roleSelect(member) {
  const select = el("select", "role-select");
  select.setAttribute("aria-label", `${member.name}'s role`);
  for (const title of DIRECTORY_TITLES) {
    const option = el("option", "", title);
    option.value = title;
    select.append(option);
  }
  select.value = titleOf(member);
  select.addEventListener("change", async () => {
    select.disabled = true;
    const title = select.value;
    try {
      // Only the PI has Lab Management Mode, so it's turned off for anyone who stops being the PI.
      await Store.saveMember(member.email, memberData(member, { role: ROLE_FOR_TITLE[title], title, ...(title === "PI" ? {} : { labManagement: false }) }));
      await refresh();
      setStatus(`${member.name} is now ${title === "RA" ? "an" : "a"} ${title}.`);
    } catch (error) {
      select.value = titleOf(member);
      setStatus(friendlyError(error), !error.calledOff);
    } finally {
      select.disabled = false;
    }
  });
  return select;
}

function memberRow(member) {
  const own = member.email === me.email;
  const unsavedNote = el("span", "unsaved-note", "Unsaved changes");
  unsavedNote.hidden = true;
  const save = actionButton("Saved training", async () => {
    await Store.saveMember(member.email, memberData(member, { skills: skills.read() }));
    await refresh();
    setStatus(own ? "Saved your training." : `Saved ${member.name}'s training.`);
  });
  // The button only becomes a save button once something has changed.
  const showChanged = (changed) => {
    unsavedNote.hidden = !changed;
    save.textContent = changed ? "Save training" : "Saved training";
    save.disabled = !changed;
  };
  const skills = skillPicker(member.skills, { trackChanges: true, onChange: showChanged });
  showChanged(false);
  const buttons = [unsavedNote, save];
  if (!own) {
    buttons.push(actionButton("Edit Schedule", async () => {
      setActingFor(member.email);
      showPage("update");
      showTab("entries");
    }));
    buttons.push(actionButton("Remove", async () => {
      await Store.deleteMember(member.email);
      shownMembers.delete(member.email);
      await refresh();
      setStatus(`Removed ${member.name} and their schedule.`);
    }));
  }
  if (!own) buttons.unshift(labeled("Role", roleSelect(member)));
  const row = el("div", "member-card");
  row.dataset.email = member.email;
  const top = el("div", "member-card-top");
  const actions = el("div", "entry-actions");
  actions.append(...buttons);
  top.append(personHeader(member), actions);
  row.append(top, skills.node);
  return row;
}

// Everyone on the lab list, including you, so your own training is changed the same way as anyone else's.
function labMembers() {
  return [...members].sort((a, b) => a.name.localeCompare(b.name));
}

function setShownMembers(emails) {
  shownMembers = new Set(emails);
  renderMemberList();
}

function pickerSummaryText(total) {
  return shownMembers.size
    ? `Showing ${shownMembers.size} of ${total} lab member${total === 1 ? "" : "s"}`
    : "Choose lab members to show";
}

// Lab members starts empty; reviewers tick the people they want to see in this checkbox drop-down.
// Ticking updates the drop-down in place rather than rebuilding it, so the page doesn't jump.
function renderMemberPicker(others) {
  const details = el("details", "multi-select");
  details.open = memberPickerOpen;
  details.addEventListener("toggle", () => {
    memberPickerOpen = details.open;
  });
  const summary = el("summary", "", pickerSummaryText(others.length));
  const boxes = [];
  const showChosen = () => {
    for (const box of boxes) box.checked = shownMembers.has(box.value);
    summary.textContent = pickerSummaryText(others.length);
    renderShownMembers(others);
  };
  const panel = el("div", "multi-select-panel");
  const quick = el("div", "multi-select-actions");
  const quickButton = (text, emails) => {
    const button = el("button", "link-button", text);
    button.type = "button";
    button.addEventListener("click", () => {
      shownMembers = new Set(emails);
      showChosen();
    });
    return button;
  };
  quick.append(quickButton("Show everyone", others.map((member) => member.email)), quickButton("Clear", []));
  panel.append(quick);
  for (const member of others) {
    const option = el("label", "multi-option");
    const box = el("input");
    box.type = "checkbox";
    box.value = member.email;
    box.checked = shownMembers.has(member.email);
    box.addEventListener("change", () => {
      if (box.checked) shownMembers.add(member.email);
      else shownMembers.delete(member.email);
      showChosen();
    });
    boxes.push(box);
    option.append(box, personHeader(member));
    panel.append(option);
  }
  details.append(summary, panel);
  return details;
}

function renderShownMembers(others) {
  const shown = others.filter((member) => shownMembers.has(member.email));
  document.getElementById("member-list").replaceChildren(...(shown.length
    ? shown.map(memberRow)
    : [el("p", "muted", "Choose people above to see and edit their training.")]));
}

// Clicking anywhere outside the open drop-down, or pressing Escape, closes it.
// The drop-down menus in the top bar, as [wrapper, button, menu] ids.
const NAV_MENUS = [["schedules-wrap", "schedules-button", "schedules-menu"], ["manage-link", "manage-button", "manage-menu"]];

function setNavMenu(buttonId, menuId, open) {
  document.getElementById(menuId).hidden = !open;
  document.getElementById(buttonId).setAttribute("aria-expanded", String(open));
}

// Clicking outside an open menu, or pressing Escape, closes it.
function closeNavMenus(event) {
  for (const [wrapId, buttonId, menuId] of NAV_MENUS) {
    if (document.getElementById(menuId).hidden) continue;
    if (event.type === "keydown" ? event.key !== "Escape" : document.getElementById(wrapId).contains(event.target)) continue;
    setNavMenu(buttonId, menuId, false);
  }
}

function setProfileMenu(open) {
  document.getElementById("profile-menu").hidden = !open;
  document.getElementById("profile-button").setAttribute("aria-expanded", String(open));
}

// Clicking outside the profile menu, or pressing Escape, closes it.
function closeProfileMenu(event) {
  if (document.getElementById("profile-menu").hidden) return;
  if (event.type === "keydown" ? event.key !== "Escape" : document.getElementById("user-bar").contains(event.target)) return;
  setProfileMenu(false);
}

function closePopups(event) {
  closeMemberPicker(event);
  closeProfileMenu(event);
  closeNavMenus(event);
}

function closeMemberPicker(event) {
  const details = document.getElementById("member-picker").firstChild;
  if (!details || !details.open) return;
  if (event.type === "keydown" ? event.key !== "Escape" : details.contains(event.target)) return;
  details.open = false;
  memberPickerOpen = false;
}

function renderMemberList() {
  if (!isReviewer()) return;
  const others = labMembers();
  shownMembers = new Set([...shownMembers].filter((email) => others.some((member) => member.email === email)));
  const picker = document.getElementById("member-picker");
  if (!others.length) {
    picker.replaceChildren();
    document.getElementById("member-list").replaceChildren(el("p", "muted", "No one has been added yet. Add people below."));
  } else {
    picker.replaceChildren(renderMemberPicker(others));
    renderShownMembers(others);
  }
}

// My Settings: a lab manager's email alerts, or the PI's Lab Management Mode. Lab Management Mode is off unless the PI
// turns it on; then they can use the site like a lab manager, choosing which of the lab managers' emails they get
// (none to start with).
function renderMySettings() {
  const self = members.find((member) => member.email === me.email) || me;
  const nodes = [];
  if (isPi()) {
    const on = self.labManagement === true;
    const banner = el("div", `lab-mode-banner${on ? " on" : ""}`);
    banner.append(el("strong", "", on ? "Lab Management Mode is on" : "Lab Management Mode is off"));
    banner.append(el("p", "", on
      ? "You can use the site like a lab manager. Only the emails you turn on below are sent to you."
      : "As the PI, you aren't sent any lab management emails or shown the lab manager tools. If there's no active lab manager, for instance during turnover, you can turn on Lab Management Mode to use the site like one."));
    const toggle = el("button", on ? "secondary" : "primary", on ? "Turn off Lab Management Mode" : "Enable Lab Management Mode");
    toggle.type = "button";
    toggle.addEventListener("click", async () => {
      if (!on) {
        const proceed = await askToProceed("Enable Lab Management Mode",
          "You'll be able to view and use the site just like a lab manager, including reviewing requests and booking and staffing visits. Lab management emails stay off until you turn on each kind you want, but if you do, they can be a lot. The lab managers will be told you've turned this on.", "Enable");
        if (!proceed) return;
      }
      toggle.disabled = true;
      try {
        await Store.saveMember(me.email, memberData(self, { labManagement: !on }));
        await Store.createNotice({ ownerEmail: me.email, kind: "labManagement", summary: on ? "off" : "on", createdAt: new Date().toISOString() });
        await handleAuthChange({ email: me.email });
        setStatus(on ? "Lab Management Mode is off. The lab managers will be told." : "Lab Management Mode is on. The lab managers will be told.");
      } catch (error) {
        setStatus(friendlyError(error), !error.calledOff);
      } finally {
        toggle.disabled = false;
      }
    });
    banner.append(toggle);
    nodes.push(banner);
    if (on) {
      nodes.push(el("p", "notice", "We suggest leaving these off unless there's no active lab manager right now: they're meant for running the lab day to day, and can fill your inbox quickly."));
      nodes.push(emailSettings(self));
    }
  } else if (isReviewer()) {
    nodes.push(emailSettings(self));
  }
  document.getElementById("my-info").replaceChildren(...nodes);
}

let newMemberSkills = null;

function renderNewMemberTitle() {
  const select = document.getElementById("new-member-title");
  select.replaceChildren(...DIRECTORY_TITLES.map((title) => {
    const option = el("option", "", title);
    option.value = title;
    return option;
  }));
  select.value = "RA";
}

function renderNewMemberSkills() {
  newMemberSkills = skillPicker([]);
  document.getElementById("new-member-skills").replaceChildren(newMemberSkills.node);
}

async function addMember() {
  const emailEl = document.getElementById("new-member-email");
  const nameInput = document.getElementById("new-member-name");
  const email = emailEl.value.trim().toLowerCase();
  const name = nameInput.value.trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) throw new Error("Please enter their USC email.");
  if (!name) throw new Error("Please enter their name.");
  await Store.saveMember(email, {
    name,
    role: ROLE_FOR_TITLE[document.getElementById("new-member-title").value],
    title: document.getElementById("new-member-title").value,
    skills: newMemberSkills.read(),
  });
  shownMembers.add(email);
  emailEl.value = "";
  nameInput.value = "";
  renderNewMemberSkills();
  await refresh();
  setStatus(`${name} can now sign in with ${email}.`);
}

function friendlyError(error) {
  if (error.code === "permission-denied") return "You don't have permission to do that. Try signing out and back in.";
  if (error.code === "unavailable") return "Couldn't reach the server. Please check your connection and try again.";
  return error.message;
}

function updateSaveVisibility() {
  const needsReview = activeTab === "class" && reviewEl.hidden;
  saveButton.hidden = needsReview || activeTab === "entries";
  saveButton.textContent = activeTab === "ooo" && !enteringForOther() && ownTimeOffNeedsReview() ? "Send for review" : "Save";
}

function clearEditing() {
  editing = null;
  updateEditingBanner();
}

function showTab(tab) {
  activeTab = tab;
  for (const button of document.querySelectorAll(".tab")) {
    button.setAttribute("aria-selected", String(button.dataset.tab === tab));
    document.getElementById(`panel-${button.dataset.tab}`).hidden = button.dataset.tab !== tab;
  }
  setStatus("");
  if (tab === "conflict" && !conflictRowsEl.children.length) addRow(conflictRowsEl);
  // Opening Request Time Off marks your newly decided requests as seen.
  document.getElementById("my-requests").hidden = tab !== "ooo" || enteringForOther();
  if (tab === "ooo" && me) {
    renderMyRequests();
    markRequestsSeen();
  }
  // My availability shows your own times as a week calendar, with the list of them underneath.
  if (tab === "entries") {
    mountCalendar("mine-home");
    setCalendarView("mine");
  }
  updateSaveVisibility();
}

function resetForm() {
  clearEditing();
  rowsEl.replaceChildren();
  conflictRowsEl.replaceChildren();
  reviewEl.hidden = true;
  document.getElementById("schedule-file").value = "";
  for (const id of ["conflict-from", "conflict-to", "conflict-note", "ooo-from", "ooo-to", "ooo-note", "ooo-start", "ooo-end"]) {
    document.getElementById(id).value = "";
  }
  conflictFrequency.set({});
  if (activeTab === "conflict") addRow(conflictRowsEl);
  updateSaveVisibility();
}

async function saveActiveTab() {
  const editingId = editing && editing.id;
  const owner = targetEmail();
  const mine = availability.filter((block) => block.ownerEmail === owner);
  const original = editingId && mine.find((block) => block.id === editingId);
  let done;
  if (activeTab === "class") {
    const form = readClassForm();
    if (editingId) {
      const [first, ...others] = form.rows.map((row) => ({ ownerEmail: owner, type: "class", semester: form.semester, ...row, from: form.from, to: form.to }));
      done = await proposeChange({ creates: others, updates: [{ id: editingId, data: first }] }, `Change "${describeEntry(original)}" to "${describeEntry(first)}"`);
    } else {
      const plan = planClassChange(mine, owner, form);
      const semesterName = (semesters.find((semester) => semester.id === form.semester) || {}).name || form.semester;
      done = await proposeChange(plan, `New ${semesterName} class times from ${formatIso(form.from)} to ${formatIso(form.to)}: ${form.rows.map((row) => `${row.days.join(", ")} ${formatTime(row.start)} – ${formatTime(row.end)}`).join("; ")}`);
    }
  } else if (activeTab === "conflict") {
    const [first, ...others] = conflictDocs(owner, readConflictForm());
    if (editingId) {
      done = await proposeChange({ creates: others, updates: [{ id: editingId, data: first }] }, `Change "${describeEntry(original)}" to "${describeEntry(first)}"`);
    } else {
      done = await proposeChange({ creates: [first, ...others] }, "");
    }
  } else {
    done = await saveTimeOffFor(owner, editingId, readTimeOffForm());
  }
  await refresh();
  resetForm();
  setStatus(owner === me.email ? done : `${done} Saved for ${nameFor(owner)}.`.replace("Saved. Saved for", "Saved for"));
}

// --- Loading and signing in ---

// Lab members can't see the lab list, so for them names come from the Lab Directory (or the lab managers' entries).
function nameFor(email) {
  const member = members.find((candidate) => candidate.email === email)
    || directory.find((entry) => entry.email === email)
    || reviewerContacts.find((contact) => contact.email === email);
  return member ? member.name : email;
}

function buildBlocks() {
  const entries = availability.map((block) => ({ ...block, member: nameFor(block.ownerEmail) }));
  const requests = timeOff
    .filter((request) => request.status !== "declined")
    .map((request) => ({ ...request, type: "ooo", member: nameFor(request.ownerEmail) }));
  // Times a pending change would add are shown faintly so people can see what they've asked for.
  const proposed = changeRequests
    .filter((request) => request.status === "pending")
    .flatMap((request) => [...request.plan.creates, ...request.plan.updates.map((update) => update.data)]
      .map((data) => ({ ...data, ghost: true, requestId: request.id, ownerEmail: request.ownerEmail, member: nameFor(request.ownerEmail) })));
  return [...entries, ...requests, ...proposed];
}

// Only reviewers ask for everyone's entries. For anyone else the database refuses that request.
async function refresh() {
  const scope = isReviewer() ? undefined : me.email;
  const [people, loadedAvailability, loadedTimeOff, loadedChanges, loadedAppointments, loadedStaffing, contacts, profile, loadedDirectory, loadedProfiles, loadedPrivate, loadedSettings, loadedNoClasses, loadedReference, loadedPrefs] = await Promise.all([
    isReviewer() ? Store.listMembers() : [me],
    Store.listAvailability(scope),
    Store.listTimeOff(scope),
    Store.listChangeRequests(scope),
    // Everyone sees the Lab Calendar.
    Store.listAppointments(),
    // Everyone sees who's staffing each visit.
    Store.listStaffing(),
    // Everyone can see who the reviewers are, so the site can say who's emailed about what they do.
    isReviewer() ? [] : Store.listReviewers(),
    Store.getProfile(me.email),
    Store.listDirectory(),
    // Everyone sees birthdays, favorites and dietary restrictions/allergies; only lab managers see graduation dates.
    Store.listProfiles(),
    // RAs can't see a PI's phone number, so they don't ask for it.
    isReviewer() || isGrad() ? Store.listPrivatePhones() : [],
    Store.getSettings(),
    Store.listNoClasses(isReviewer() ? undefined : me.email),
    isReviewer() ? Store.listReferenceDays() : [],
    Store.getPrefs(me.email),
  ]);
  prefs = loadedPrefs;
  referenceDays = loadedReference;
  noClasses = loadedNoClasses;
  // Calendars saved under Website management replace the ones published with the site.
  calendarSettings = loadedSettings;
  warnIfScriptStopped(loadedSettings.health);
  if (loadedSettings.academic) {
    semesters = loadedSettings.academic.semesters;
    events = loadedSettings.academic.events;
  }
  if (loadedSettings.holidays) staffHolidays = loadedSettings.holidays.holidays;
  members = people.map((member, index) => ({ ...member, skills: normalizeSkills(member.skills), color: COLORS[index % COLORS.length] }));
  availability = loadedAvailability;
  timeOff = loadedTimeOff;
  changeRequests = loadedChanges;
  appointments = loadedAppointments;
  staffing = loadedStaffing;
  reviewerContacts = isReviewer() ? members.filter(actsAsLabManager) : contacts;
  myProfile = profile;
  directory = loadedDirectory;
  profiles = loadedProfiles;
  privatePhones = loadedPrivate;
  if (isReviewer() && await syncDirectory()) {
    [directory, privatePhones] = await Promise.all([Store.listDirectory(), Store.listPrivatePhones()]);
  }
  // Birthdays used to be saved with the year. Each person's is trimmed to the month and day when they next sign in.
  if (myProfile && myProfile.birthday && myProfile.birthday.length > 5) {
    myProfile = { ...myProfile, birthday: birthdayMonthDay(myProfile.birthday) };
    await Store.saveProfile(me.email, myProfile);
  }
  blocks = buildBlocks();
  render();
}

function renderActingFor() {
  const field = document.getElementById("acting-for-field");
  field.hidden = !isReviewer();
  if (!isReviewer()) return;
  if (actingFor && !members.some((member) => member.email === actingFor)) actingFor = null;
  const select = document.getElementById("acting-for");
  const option = (email, text) => {
    const node = el("option", "", text);
    node.value = email;
    return node;
  };
  const others = members.filter((member) => member.email !== me.email).sort((a, b) => a.name.localeCompare(b.name));
  select.replaceChildren(option(me.email, `Myself (${me.name})`), ...others.map((member) => option(member.email, member.name)));
  select.value = targetEmail();
  const name = nameFor(targetEmail());
  const note = document.getElementById("acting-for-note");
  note.hidden = !enteringForOther();
  note.textContent = enteringForOther()
    ? `You're entering ${name}'s unavailable times. Everything you save for ${name} applies straight away, without review, and they'll see it on their calendar.`
    : "";
  document.querySelector('.tab[data-tab="entries"]').textContent = enteringForOther() ? `${name}'s Availability` : "My Availability";
}

function setActingFor(email) {
  actingFor = email === me.email ? null : email;
  renderNoClasses();
  if (isMineView()) setCalendarView("mine");
  resetForm();
  renderActingFor();
  renderMyEntries();
  updateSaveVisibility();
}

function showPage(page) {
  activePage = page;
  document.getElementById("page-calendar").hidden = page !== "calendar";
  document.getElementById("page-update").hidden = page !== "update";
  document.getElementById("page-manage").hidden = page !== "manage";
  document.getElementById("page-profile").hidden = page !== "profile";
  document.getElementById("page-directory").hidden = page !== "directory";
  document.getElementById("page-admin").hidden = page !== "admin";
  if (page === "profile") fillProfileForm();
  if (page === "calendar") {
    mountCalendar("calendar-home");
    setCalendarView("appointments");
  } else if (page === "admin") {
    setAdminView(adminView);
  } else if (page === "update" && activeTab === "entries") {
    mountCalendar("mine-home");
    setCalendarView("mine");
  }
  for (const link of document.querySelectorAll(".page-link, .menu-item[data-page]")) {
    if (link.dataset.page === page) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  // Schedules is highlighted when one of the pages in its menu is open.
  const schedules = document.getElementById("schedules-button");
  if (["calendar", "update"].includes(page)) schedules.setAttribute("aria-current", "page");
  else schedules.removeAttribute("aria-current");
  const manage = document.getElementById("manage-button");
  if (page === "manage") manage.setAttribute("aria-current", "page");
  else manage.removeAttribute("aria-current");
}

function showScreen(screen) {
  document.getElementById("profile-menu-profile").hidden = screen !== "app";
  setProfileMenu(false);
  document.getElementById("signin-screen").hidden = screen !== "signin";
  document.getElementById("not-listed-screen").hidden = screen !== "not-listed";
  document.getElementById("app-screen").hidden = screen !== "app";
  document.getElementById("user-bar").hidden = screen === "signin";
  document.getElementById("page-nav").hidden = screen !== "app";
}

async function handleAuthChange(user) {
  if (stopWatchingPending) stopWatchingPending();
  stopWatchingPending = null;
  livePending = null;
  reviewFilter = "pending";
  me = null;
  members = [];
  availability = [];
  timeOff = [];
  changeRequests = [];
  appointments = [];
  staffing = [];
  reviewerContacts = [];
  myProfile = null;
  directory = [];
  profiles = [];
  privatePhones = [];
  noClasses = [];
  calendarSettings = { academic: null, holidays: null };
  onboarding = false;
  directoryTab = "all";
  directoryView = "directory";
  availabilityRoles = new Set();
  bookingFilter = "waiting";
  blocks = [];
  actingFor = null;
  shownMembers = new Set();
  memberPickerOpen = false;
  teamShown = new Set();
  calendarView = "appointments";
  adminView = "team";
  staffingOverlay = false;
  overlayPerson = "";
  teamView = "unavailability";
  messagesEl.replaceChildren();
  if (academicError) showMessage(academicError);
  if (!user) {
    showScreen("signin");
    return;
  }
  const email = user.email.toLowerCase();
  document.getElementById("user-email").textContent = email;
  try {
    const member = await Store.getMember(email);
    if (!member) {
      document.getElementById("not-listed-email").textContent = email;
      showScreen("not-listed");
      return;
    }
    me = member;
    document.getElementById("manage-link").hidden = !isReviewer();
    // The PI always has My Settings, for Lab Management Mode.
    document.getElementById("profile-menu-settings").hidden = !isReviewer() && !isPi();
    document.getElementById("booking-section").hidden = !isBooker();
    document.getElementById("admin-link").hidden = !isReviewer();
    document.getElementById("ooo-help").textContent = ownTimeOffNeedsReview()
      ? "Ask for time you won't be in the lab: whole days, or part of a single day. A lab manager reviews it; until then it shows as waiting for review. Your requests and their decisions are listed below."
      : "Add time you won't be in the lab, either whole days or part of a single day. It's saved straight away, and reviewers are emailed about it.";
    if (isReviewer()) {
      renderNewMemberSkills();
      renderNewMemberTitle();
    }
    showScreen("app");
    await refresh();
    watchPendingRequests();
    bookingFilter = isReviewer() ? "waiting" : "mine";
    mountCalendar("calendar-home");
    setCalendarView("appointments");
    const hasPending = isReviewer() &&
      (timeOff.some((request) => request.status === "pending") || changeRequests.some((request) => request.status === "pending"));
    showTab("class");
    showManageTab("review");
    // Links in request emails end in #review, which opens Review requests. Links in booking emails end in
    // #visit=<key>, which opens that visit's staffing.
    const hash = (window.location || {}).hash || "";
    const fromEmail = isReviewer() && hash === "#review";
    const visitFromEmail = isReviewer() && hash.startsWith("#visit=") ? decodeURIComponent(hash.slice(7)) : "";
    // The first time someone signs in, they fill in their profile before anything else, and again if it's
    // missing something added since, such as a last name.
    if (!myProfile || !myLastName()) {
      startOnboarding();
      return;
    }
    showPage((hasPending || fromEmail) && !visitFromEmail ? "manage" : "calendar");
    if (visitFromEmail) openVisitFromLink(visitFromEmail);
    // Reminders to add the next USC dates link to #website.
    if (isReviewer() && hash === "#website") {
      showPage("manage");
      showManageTab("website");
    }
  } catch (error) {
    showMessage(`Couldn't load your unavailable times (${friendlyError(error)}).`);
  }
}

function wireUpEvents() {
  document.getElementById("today").addEventListener("click", () => goTo(new Date()));
  document.getElementById("prev-week").addEventListener("click", () => goTo(addDays(selected, -7)));
  document.getElementById("next-week").addEventListener("click", () => goTo(addDays(selected, 7)));
  document.getElementById("prev-month").addEventListener("click", () => shiftMiniMonth(-1));
  document.getElementById("next-month").addEventListener("click", () => shiftMiniMonth(1));
  document.getElementById("prev-year").addEventListener("click", () => shiftMiniMonth(-12));
  document.getElementById("next-year").addEventListener("click", () => shiftMiniMonth(12));
  document.getElementById("add-row").addEventListener("click", () => addRow(rowsEl));
  document.getElementById("add-conflict-row").addEventListener("click", () => addRow(conflictRowsEl));
  document.getElementById("manual").addEventListener("click", () => {
    if (!rowsEl.children.length) addRow(rowsEl);
    reviewEl.hidden = false;
    updateSaveVisibility();
  });
  document.getElementById("schedule-file").addEventListener("change", (event) => {
    const [file] = event.target.files;
    if (file) handleFile(file);
  });
  for (const link of document.querySelectorAll("[data-page]")) {
    link.addEventListener("click", () => showPage(link.dataset.page));
  }
  for (const button of document.querySelectorAll(".tab")) {
    button.addEventListener("click", () => {
      if (editing) resetForm();
      showTab(button.dataset.tab);
    });
  }
  semesterEl.addEventListener("change", () => {
    applySemesterDates();
    renderNoClasses();
  });
  document.getElementById("acting-for").addEventListener("change", (event) => setActingFor(event.target.value));
  document.getElementById("mode-new").addEventListener("change", applySemesterDates);
  document.getElementById("mode-changed").addEventListener("change", applySemesterDates);
  document.getElementById("cancel-edit").addEventListener("click", () => {
    resetForm();
    showTab("entries");
  });
  for (const button of document.querySelectorAll("[data-directory-view]")) {
    button.addEventListener("click", () => {
      directoryView = button.dataset.directoryView;
      renderDirectory();
    });
  }
  document.getElementById("staffing-overlay").addEventListener("change", (event) => {
    staffingOverlay = event.target.checked;
    if (!staffingOverlay) overlayPerson = "";
    renderStaffingTools();
    renderWeek();
  });
  document.getElementById("person-overlay").addEventListener("change", (event) => {
    overlayPerson = event.target.value;
    renderWeek();
  });
  for (const button of document.querySelectorAll("[data-admin]")) {
    button.addEventListener("click", () => setAdminView(button.dataset.admin));
  }
  for (const button of document.querySelectorAll("[data-team]")) {
    button.addEventListener("click", () => {
      teamView = button.dataset.team;
      setAdminView("team", { keepSelection: true });
    });
  }
  for (const button of document.querySelectorAll(".manage-tab")) {
    button.addEventListener("click", () => showManageTab(button.dataset.manage));
  }
  document.getElementById("save-profile").addEventListener("click", async () => {
    const button = document.getElementById("save-profile");
    button.disabled = true;
    try {
      await saveProfileForm();
    } catch (error) {
      setProfileStatus(friendlyError(error), true);
    } finally {
      button.disabled = false;
    }
  });
  for (const id of ["check-date", "check-mode", "check-start", "check-end", "check-kind"]) {
    document.getElementById(id).addEventListener("change", renderAvailabilityCheck);
  }
  document.getElementById("dialog-close").addEventListener("click", () => dialogEl.close());
  closeOnOutsideClick(dialogEl);
  closeOnOutsideClick(document.getElementById("email-dialog"));
  document.addEventListener("click", closePopups);
  document.addEventListener("keydown", closePopups);
  document.getElementById("profile-button").addEventListener("click", () => {
    setProfileMenu(document.getElementById("profile-menu").hidden);
  });
  document.getElementById("profile-menu").addEventListener("click", () => setProfileMenu(false));
  for (const [, buttonId, menuId] of NAV_MENUS) {
    document.getElementById(buttonId).addEventListener("click", () => setNavMenu(buttonId, menuId, document.getElementById(menuId).hidden));
    document.getElementById(menuId).addEventListener("click", () => setNavMenu(buttonId, menuId, false));
  }
  // Each Lab Management tab is also in its menu.
  for (const item of document.querySelectorAll("[data-manage-go]")) {
    item.addEventListener("click", () => {
      showPage("manage");
      showManageTab(item.dataset.manageGo);
    });
  }
  document.getElementById("save-academic").addEventListener("click", () => saveWebsiteData("academic"));
  document.getElementById("save-holidays").addEventListener("click", () => saveWebsiteData("holidays"));
  // The logo and title go home to the calendar, except while someone is still filling in their profile.
  document.getElementById("home-link").addEventListener("click", (event) => {
    event.preventDefault();
    if (me && !onboarding) showPage("calendar");
  });
  // Closing a dialog redraws the week, so a block dragged but not saved goes back where it was.
  dialogEl.addEventListener("close", () => {
    if (me) renderWeek();
  });
  document.getElementById("add-member").addEventListener("click", async () => {
    try {
      await addMember();
    } catch (error) {
      setStatus(friendlyError(error), !error.calledOff);
    }
  });
  for (const id of ["sign-in", "sign-out", "not-listed-sign-out"]) {
    document.getElementById(id).addEventListener("click", async () => {
      try {
        await (id === "sign-in" ? Store.signIn() : Store.signOut());
      } catch (error) {
        if (error.code !== "auth/popup-closed-by-user") showMessage(`Couldn't sign in (${friendlyError(error)}).`);
      }
    });
  }
  saveButton.addEventListener("click", async () => {
    saveButton.disabled = true;
    try {
      await saveActiveTab();
    } catch (error) {
      setStatus(friendlyError(error), !error.calledOff);
    } finally {
      saveButton.disabled = false;
    }
  });
}

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-cache" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

async function init() {
  wireUpEvents();
  updateSaveVisibility();
  try {
    const academic = await loadJson(ACADEMIC_PATH);
    semesters = academic.semesters;
    events = academic.events;
  } catch (error) {
    academicError = `Couldn't load ${ACADEMIC_PATH} (${error.message}), so USC dates aren't shown and classes aren't limited to semester dates.`;
  }
  try {
    staffHolidays = (await loadJson(STAFF_HOLIDAYS_PATH)).holidays;
  } catch (error) {
    academicError += ` Couldn't load ${STAFF_HOLIDAYS_PATH} (${error.message}), so visits are scheduled on staff holidays too.`;
  }
  if (!Store.isConfigured()) {
    showScreen("signin");
    document.getElementById("sign-in").hidden = true;
    showMessage("Sign-in isn't set up yet. Add your Firebase project's values to firebase-config.js.");
    return;
  }
  Store.onAuthChange(handleAuthChange);
}

init();
