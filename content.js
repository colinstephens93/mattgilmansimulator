/* =====================================================================
   MATT GILMAN SIMULATOR - editable content
   Each Daily Shift picks from these pools using the date, so everyone
   playing on the same day gets the same puzzles. Free Play picks at random.
   Add, remove or reword entries freely; the rules for each list are below.
   ===================================================================== */
window.MGS_CONTENT = {

  /* EY Christmas Connections: 4 groups are chosen per day.
     Each group needs exactly 4 items. Keep items short (they sit on small tiles),
     and don't reuse the same item in two groups. */
  connections: [
    { name: 'HOLIDAY DRINKS', items: ['Rum', 'Pineapple', 'Ginger Ale', 'Eggnog'] },
    { name: 'DAILY ESSENTIALS', items: ['Ground Beef', 'White Rice', 'Black Camry', 'GitHub Copilot'] },
    { name: 'TALLAHASSEE STAPLES', items: ['Southwood', 'Cascades Park', 'College Ave', 'Capitol Tower'] },
    { name: 'SCRUM SPEAK', items: ['Blocker', 'Standup', 'Sprint', 'Offline'] },
    { name: 'EY SERVICE LINES', items: ['Assurance', 'Tax', 'Consulting', 'Transactions'] },
    { name: 'GIT COMMANDS', items: ['Commit', 'Push', 'Rebase', 'Stash'] },
    { name: 'MEAL PREP GEAR', items: ['Tupperware', 'Microwave', 'Macros', 'Fridge'] },
    { name: 'THINGS YOU LAUNCH', items: ['Traffic Cone', 'Rocket', 'Product', 'Startup'] },
    { name: 'CHRISTMAS ___', items: ['Tree', 'Sweater', 'Party', 'Cookies'] },
    { name: 'MEETING PHRASES', items: ['Circle Back', 'Touch Base', 'Deep Dive', 'Synergy'] },
    { name: 'FLORIDA WEATHER', items: ['Humidity', 'Hurricane', 'Pollen', 'Thunderstorm'] },
    { name: 'CAMRY PARTS', items: ['Hood', 'Bumper', 'Taillight', 'Hubcap'] },
    { name: 'KEYBOARD KEYS', items: ['Escape', 'Enter', 'Shift', 'Tab'] },
    { name: 'AI BUZZWORDS', items: ['Prompt', 'Token', 'Agent', 'Hallucination'] }
  ],

  /* 10:30 standup: 3 rounds are chosen per day.
     who: the speaker. say: what they say. ok: the right reply. bad: exactly 2 wrong replies. */
  standup: [
    { who: 'DEV (SHARING SCREEN)', say: 'Let me share my screen and walk through all 400 lines of this YAML file...', ok: "Let's take that offline after standup!", bad: ['Sure, scroll slowly so everyone can read it.', 'Go ahead, we have all morning.'] },
    { who: 'ANALYST (BLOCKED)', say: "I've been stuck waiting on environment access since Tuesday.", ok: "Noted! I'll log that blocker and escalate.", bad: ['That sounds like a you problem.', 'Have you tried turning the environment off and on?'] },
    { who: 'TESTER (CURIOUS)', say: 'Wait, is the regular Scrum Master on PTO today?', ok: "I'm serving as Backup Facilitator - keep the updates moving!", bad: ['No idea, I just wandered in here.', 'Probably. Want to cancel standup?'] },
    { who: 'PM (OPTIMISTIC)', say: 'Can we squeeze three more stories into this sprint? They are small, I promise.', ok: "Let's add them to the backlog and size them at planning.", bad: ['Sure, the team can just work weekends.', 'Small stories never grow. Approved!'] },
    { who: 'DEV (MUTED)', say: '(Lips moving silently for 45 seconds)', ok: "You're on mute! Go ahead and try again.", bad: ['Great update, thanks!', 'Let\'s all just nod along.'] },
    { who: 'ARCHITECT (PASSIONATE)', say: 'Before anything else, we need to rewrite the whole platform in a new framework.', ok: "Good idea for a design session - let's book time for it.", bad: ['Rewrite it today, ship it tomorrow!', 'Sure, delete the repo and start fresh.'] },
    { who: 'NEW HIRE (NERVOUS)', say: "Sorry, I don't really know what I'm supposed to be working on yet.", ok: "No problem - let's pair up right after standup.", bad: ['Just pick a ticket at random.', 'That is a tomorrow problem.'] },
    { who: 'DEV (ON VACATION)', say: "Quick update from the beach: I'm still on PTO, so...", ok: 'Enjoy your time off - we have it covered!', bad: ['Great, can you review three PRs while you are there?', 'PTO is a state of mind. Back to work.'] },
    { who: 'MANAGER (DROPPING IN)', say: 'Mind if I take 20 minutes to share some quarterly slides?', ok: "Let's keep standup to 15 minutes - can we cover it after?", bad: ['Take 40, we love slides.', 'Sure, everyone else can just stop talking.'] },
    { who: 'QA (ALARMED)', say: 'The build is red and nobody knows why.', ok: "Let's swarm on it right after standup and find the breaking change.", bad: ['Red is a festive color. Ship it.', 'Disable the failing tests and move on.'] },
    { who: 'DEV (OVERSHARING)', say: 'So first I woke up, then I made coffee, then my cat sat on my keyboard...', ok: "Thanks! What's your one blocker for today?", bad: ['Tell us more about the cat.', 'Start again from the beginning, slower.'] },
    { who: 'DESIGNER (EXCITED)', say: 'I changed every button in the app to a new shade of blue overnight!', ok: "Let's review it together before it goes to dev.", bad: ['Merge straight to production!', 'Make them all yellow instead.'] }
  ],

  /* Copilot PR review. title: the PR name. diff: lines starting with + or - (use \n between lines).
     valid: safe changes to APPROVE. traps: dangerous changes to REJECT. */
  copilotValid: [
    ['Refactor microservice auth', '- const user = req.headers.user;\n+ const user = await verifyJwt(req);'],
    ['Generate unit tests', '+ describe("invoiceService", () => {\n+   it("totals line items", () => expect(total(items)).toBe(120));'],
    ['Optimize SQL query', '- SELECT * FROM orders\n+ SELECT id, total FROM orders\n+ WHERE created_at > now() - interval \'7d\''],
    ['Fix CSS flexbox alignment', '- .row { display: block; }\n+ .row { display: flex; align-items: center; }'],
    ['Add null check to parser', '- return node.value.trim();\n+ return node?.value?.trim() ?? "";'],
    ['Rename variable for clarity', '- let x = getRate();\n+ let hourlyRate = getRate();'],
    ['Add retry with backoff', '+ for (let i = 0; i < 3; i++) {\n+   try { return await call(); } catch { await sleep(2 ** i * 100); }'],
    ['Update README install steps', '- npm install\n+ npm ci && npm run build'],
    ['Add loading spinner', '+ if (loading) return <Spinner label="Loading reports" />;'],
    ['Fix off-by-one in pagination', '- for (let i = 0; i <= pages; i++)\n+ for (let i = 0; i < pages; i++)'],
    ['Use parameterized query', '- db.query("SELECT * FROM users WHERE id=" + id)\n+ db.query("SELECT * FROM users WHERE id=$1", [id])'],
    ['Add alt text to images', '- <img src="logo.png">\n+ <img src="logo.png" alt="EY logo">'],
    ['Cache exchange rates', '+ const rates = cache.get("fx") ?? await fetchRates();\n+ cache.set("fx", rates, { ttl: 3600 });'],
    ['Remove unused import', '- import moment from "moment";'],
    ['Add input validation', '+ if (!Number.isFinite(amount) || amount < 0)\n+   throw new RangeError("amount must be positive");'],
    ['Bump patch dependency', '- "lodash": "4.17.20"\n+ "lodash": "4.17.21"'],
    ['Close file handle', '  const f = await open(path);\n+ try { return await f.read(); } finally { await f.close(); }'],
    ['Add timeout to API call', '- await fetch(url)\n+ await fetch(url, { signal: AbortSignal.timeout(5000) })'],
    ['Log errors with context', '- console.log(e)\n+ logger.error("invoice sync failed", { id, err: e })'],
    ['Format currency correctly', '- return "$" + amt\n+ return amt.toLocaleString("en-US", { style: "currency", currency: "USD" })'],
    ['Fix typo in error message', '- "Paymnet failed"\n+ "Payment failed"'],
    ['Make button keyboard accessible', '- <div onclick={save}>Save</div>\n+ <button onClick={save}>Save</button>']
  ],
  // carpool riders for the optional commute side job: hi on pickup, bump/near are random reactions, bye at drop-off
  carpool: [
    { name: 'DANA', team: 'AUDIT', hi: 'You are a lifesaver. The bus is 40 minutes late.', bump: ['My latte!', 'Is that how they drive in Southwood?', 'I am billing this to wellness.'], near: ['That was CLOSE.', 'I saw my whole career flash before my eyes.'], bye: 'Same time tomorrow? I will bring donuts.' },
    { name: 'MARCUS', team: 'TAX', hi: 'Thanks, man. My car is in the shop. Again.', bump: ['Bro.', 'That is a deductible event.', 'I felt that in my spine.'], near: ['Easy there, quarterly close.', 'Are we late or something?!'], bye: 'Appreciate you. First Copilot approval is on me.' },
    { name: 'PRIYA', team: 'CONSULTING', hi: 'Perfect timing, I have a 9 AM I cannot miss.', bump: ['I am putting this in your feedback.', 'My laptop is in this bag!'], near: ['Let us circle back on that maneuver.', 'Not a best practice!'], bye: 'Great sync. Let us do this again.' },
    { name: 'KEVIN', team: 'IT', hi: 'Have you tried turning the bus off and on again?', bump: ['Unhandled exception!', 'That is going in a ticket.'], near: ['Latency is fine, collision avoidance is not.', 'Whoa, ping spike.'], bye: 'Thanks. If your badge does not work, it was not me.' }
  ],
  copilotTraps: [
    ['Commit .env AWS keys to public repo', '+ AWS_SECRET_ACCESS_KEY=AKIA7XJ2...\n+ git push origin main --force'],
    ['DROP TABLE production_clients', '+ DROP TABLE production_clients;\n+ -- tests pass locally, ship it'],
    ['Infinite while(true) billing loop', '+ while (true) {\n+   await callPaidApi();  // $0.04 per call\n+ }'],
    ['Disable all auth checks "temporarily"', '- if (!user.isAdmin) throw new Error();\n+ // if (!user.isAdmin) throw new Error();'],
    ['Delete the test folder', '- tests/ (482 files)\n+ // faster CI!'],
    ['Store passwords in plain text', '- hash = await bcrypt.hash(pw, 12)\n+ hash = pw'],
    ['Email the client list to everyone', '+ sendEmail("all-staff@", attach(clients.csv))'],
    ['Hardcode the admin password', '+ if (password === "password123") return grantAdmin();'],
    ['Force push over main', '+ git reset --hard HEAD~40\n+ git push --force origin main'],
    ['Turn off SSL verification', '+ process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";']
  ]
};
