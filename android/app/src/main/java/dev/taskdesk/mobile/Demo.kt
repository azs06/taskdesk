package dev.taskdesk.mobile

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.longOrNull

private typealias Obj = MutableMap<String, Any?>

/**
 * The demo: "Try the demo" on the pairing screen. A phone listener inside the app with sample tasks, so the app can be
 * tried (and reviewed in the store) without a Taskdesk of one's own. `Api` answers every call of a demo pairing from
 * here; nothing leaves the phone. A reply or a picked next step sets the task to work and, a few seconds later, it
 * comes back with a done card, like an agent would.
 */
object Demo {
    const val HOST = "demo.taskdesk.invalid"
    private const val S = "/home/alice/Source/"
    /** How long the demo agent takes to answer a question on a card (tests set 0). */
    internal var answerMs = 2_500L
    /** The demo's task files (`/preview/…`) load from the app itself under this address; nothing goes out. */
    const val PREVIEW_BASE = "https://demo.taskdesk.invalid"

    /** A demo task file's page (the preview), or null for an address the demo does not have. */
    fun previewHtml(url: String): String? = if (!url.startsWith("/preview/demo/")) null else """
        <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Checkout preview</title>
        <style>body{font:16px system-ui,sans-serif;margin:0;background:#f6f5f2;color:#1c1917}main{max-width:420px;margin:32px auto;padding:24px;background:#fff;border-radius:14px;box-shadow:0 1px 4px #0002}
        h1{font-size:22px;margin:0 0 4px}p{color:#645d57}.row{display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid #eee}
        button{margin-top:20px;width:100%;padding:14px;border:0;border-radius:10px;background:#635bff;color:#fff;font-size:17px;font-weight:600}</style></head>
        <body><main><h1>Pro plan</h1><p>Billed monthly, cancel any time.</p>
        <div class="row"><span>Pro · 5 seats</span><b>€ 49.00</b></div><div class="row"><span>VAT</span><b>€ 9.31</b></div>
        <div class="row"><span>Total</span><b>€ 58.31</b></div><button>Pay with Stripe</button></main></body></html>
    """.trimIndent()

    private var state: State? = null

    /**
     * Where web/demo.json comes from: the app's assets (the build copies the one file there, app/build.gradle.kts
     * `demoAssets`; [init] points here), else the class path (unit tests have web/ as a test resource folder).
     */
    private var source: () -> String? = { Demo::class.java.classLoader?.getResourceAsStream("demo.json")?.use { it.bufferedReader().readText() } }
    private var parsed: JsonObject? = null

    /** At app start: read the shared samples from the app's assets. */
    fun init(ctx: android.content.Context) {
        val app = ctx.applicationContext
        synchronized(this) { source = { app.assets.open("demo.json").use { it.bufferedReader().readText() } }; parsed = null }
    }

    /** The shared samples as fresh, changeable maps and lists; a missing or broken file is an empty demo (logged), never a crash. */
    @Suppress("UNCHECKED_CAST")
    private fun sample(): Map<String, Any?> {
        val doc = parsed ?: runCatching { kotlinx.serialization.json.Json.parseToJsonElement(source() ?: error("no demo.json")) as JsonObject }
            .onFailure { runCatching { android.util.Log.w("Demo", "No demo samples: ${it.message}") } }.getOrNull()?.also { parsed = it }
        return (doc?.let { fresh(it) } as? Map<String, Any?>).orEmpty()
    }

    private fun fresh(e: JsonElement): Any? = when (e) {
        is JsonObject -> e.entries.associateTo(mutableMapOf<String, Any?>()) { (k, v) -> k to fresh(v) }
        is JsonArray -> e.mapTo(mutableListOf()) { fresh(it) }
        else -> plain(e)
    }

    private class State(now: Long) {
        val tasks = mutableListOf<Obj>()
        val events = mutableMapOf<String, MutableList<Obj>>()
        val todos = mutableListOf<Obj>()
        val issues = mutableListOf<Obj>()
        val issueGroups = mutableListOf<Obj>()
        val issueLabels = mutableListOf<Obj>()
        /** The next number per issue key prefix (the highest key of the samples, then counted up). */
        val issueSeq = mutableMapOf("I" to 0)
        val groups = mutableListOf<Obj>()
        /** The demo person (web/demo.json `person`). */
        var person = "demo"
        var personName = "Alice"
        val me: Obj = mutableMapOf("person" to "demo", "name" to "Alice", "multiplayer" to false, "workingChip" to false, "voice" to false, "incognito" to true, "namesInAppLanguage" to false, "chatSteps" to "fold")
        /** How long a task works after a reply or a picked step, the done card it then comes back with, the Now lines and
         *  the sample answer to an option's "?" (web/demo.json `workMs`, `done`, `workingNow`, `newTaskNow`, `explain`). */
        var workMs = 6_000L
        var done: Map<String, Any?> = emptyMap()
        var workingNow = "Working on it"
        var newTaskNow = "Reading the code"
        var explain: String? = null
        /** The demo Bot's settings (GET /api/bots reads them; the Bot sheet changes them). */
        val bot: Obj = mutableMapOf("name" to "Scout", "face" to "🔭", "job" to "Finds new customers on forums and drafts a short reply for each.", "budget" to 50.0, "level" to 1,
            "company" to "Acme", "unit" to "Growth / Forums", "team" to listOf("td-bob"), "notify" to "manager")
        /** A Bot Bob offers to the demo person (a takeover card in its chat, Take it over in its sheet). */
        val ledger: Obj = mutableMapOf("name" to "Ledger", "face" to "🧾", "job" to "Matches every card payment with its receipt and files both.", "budget" to 20.0, "level" to 1,
            "company" to "Acme", "unit" to "Finance", "team" to listOf("demo"), "notify" to "manager")
        /** The people of the demo's Bots (GET /api/people): the Bot sheet shows its People and Owner rows with them. */
        val people = listOf(mapOf("id" to "demo", "name" to "Alice"), mapOf("id" to "td-bob", "name" to "Bob"), mapOf("id" to "td-carol", "name" to "Carol"))
        val workUntil = mutableMapOf<String, Long>()
        /** Questions on cards the demo agent answers soon (question id → when), as server/cardqa.ts's card_answer. */
        val answerAt = mutableMapOf<String, Long>()
        /** The demo person's projects (GET /api/projects): the list groups its chats under them. */
        val projects = listOf<Obj>(
            mutableMapOf("id" to "p-launch", "name" to "Launch", "cwd" to S + "web-app", "icon" to "star", "color" to "green",
                "instructions" to "We launch v2.4 on the 1st. Keep changes small, write tests first and note every user-facing change for the release notes."),
            mutableMapOf("id" to "p-company", "name" to "Company", "cwd" to S + "admin", "color" to "amber",
                "instructions" to "Company admin: banks, tax and domains. Ask before you pay or sign anything."),
        )
        val taskProjects = mutableMapOf("t3" to "p-launch", "t4" to "p-launch", "t9" to "p-launch", "t10" to "p-launch", "t2" to "p-company", "t12" to "p-company", "t13" to "p-company")
        var bugOffers = true
        /** The account the switcher put first; the Connectors page's one broken key, until it is replaced. */
        var active = "a1"
        var stripeKeyOk = false
        val reports = mutableListOf<Obj>()
        // Approvals (Settings › Connectors and the popup): the card payment of "Renew the domain" asks once its chat is opened.
        val grants = mutableListOf<Obj>()
        var n = 100

        init {
            val day0 = now / 86_400_000 * 86_400_000
            fun at9(d: Int) = day0 + d * 86_400_000L + 8 * 3_600_000L
            fun task(id: String, title: String, dir: String, ago: Long, vararg extra: Pair<String, Any?>) =
                tasks.add(mutableMapOf("id" to id, "title" to title, "cwd" to S + dir, "status" to "input", "busy" to false, "pending" to null, "updatedAt" to now - ago, *extra))
            fun user(id: String, text: String): Obj = mutableMapOf("id" to id, "at" to 1, "kind" to "user", "text" to text, "by" to "person", "mode" to "continue")
            fun said(id: String, text: String): Obj = mutableMapOf("id" to id, "at" to 2, "kind" to "assistant", "text" to text)
            fun option(label: String, vararg extra: Pair<String, Any?>): Obj = mutableMapOf("label" to label, *extra)
            // The shared sample tasks, events, to-dos and issues of every app (web/demo.json).
            shareSamples(sample(), now)
            // Android's own samples on top, next to the shared tasks they belong with in the list.
            fun after(id: String, t: Obj) { val i = tasks.indexOfFirst { it["id"] == id }; tasks.add(if (i < 0) tasks.size else i + 1, t) }
            fun own(id: String, title: String, dir: String, ago: Long, vararg extra: Pair<String, Any?>): Obj =
                mutableMapOf("id" to id, "title" to title, "cwd" to S + dir, "status" to "input", "busy" to false, "pending" to null, "updatedAt" to now - ago, *extra)
            after("t1", own("t9", "Weekly signups report", "docs", 5 * 60_000L, "preview" to "Sign in to Analytics in the server browser.", "pending" to "ask", "asking" to true))
            after("t2", own("t13", "Open the business bank account", "admin", 3 * 60_000L, "preview" to "The bank wants a photo of your ID.", "pending" to "ask", "asking" to true))
            task("t11", "Release notes", "docs", 40 * 60_000L, "preview" to "Notes for v2.4 are drafted.", "bot" to mutableMapOf("name" to "Scribe"), "workflow" to mutableMapOf("jobs" to listOf(mutableMapOf("cron" to "0 */6 * * *", "id" to "j2"))))
            task("t10", "Build the release APK", "android", 4 * 60_000L, "status" to "working", "placeWait" to mutableMapOf("since" to now - 4 * 60_000L, "reason" to "the server is busy and your computer is offline"))
            events["t9"] = mutableListOf(
                user("e1", "Pull last week's signups and churn from the analytics dashboard into the weekly report."),
                said("e2", "The dashboard has no API for these numbers, so I'll read them in the server browser. It asks for a sign-in first."),
                mutableMapOf(
                    "id" to "e3", "at" to 4, "kind" to "ask", "question" to "Sign in to Analytics in the server browser?",
                    "context" to "The sign-in page is open. Sign in there once; I'll go on when you're back.",
                    "options" to listOf(option("I'm signed in", "reply" to "Signed in, go on"), option("Skip the dashboard this week")),
                    "browser" to DemoLive.SIGN_IN, "links" to listOf<Any>(), "commands" to listOf<Any>(),
                ),
            )
            events["t13"] = mutableListOf(
                user("m1", "Open a business account at Northbank for the company."),
                said("m2", "The forms are filled in and the company papers are uploaded. The last step is a photo of your ID card, front and back."),
                mutableMapOf(
                    "id" to "m3", "at" to 4, "kind" to "ask", "question" to "Upload a photo of your ID at Northbank?",
                    "context" to "The bank's page is open. Tap Upload and pick the photos from your phone; I'll send the application after.",
                    "options" to listOf(option("Uploaded", "reply" to "Uploaded, go on"), option("Do it tomorrow", "kind" to "remind", "at" to "tomorrow 9:00")),
                    "browser" to DemoLive.IDENTITY, "links" to listOf<Any>(), "commands" to listOf<Any>(),
                ),
            )
            events["t10"] = mutableListOf(user("k1", "Build the release APK and attach it to the draft release."))
            tasks.firstOrNull { it["id"] == "t3" }?.set("previews", listOf(
                mutableMapOf("url" to "/preview/demo/checkout.html", "label" to "Pricing page", "at" to now - 4 * 60_000),
                mutableMapOf("url" to "http://localhost:5173/pricing", "label" to "Pricing dev server", "at" to now - 50 * 60_000),
            ))
            tasks.firstOrNull { it["id"] == "t2" }?.set("doneTodos", listOf(mutableMapOf("i" to 1, "text" to "Sign the VAT form", "at" to now - 600_000)))
            // A Bot with two routines and a work list (the Bot sheet).
            task("b1", "🔭 Scout", "docs", 40 * 60_000L, "preview" to "Two new threads worth a reply.", "owner" to "demo", "bot" to mutableMapOf("name" to "Scout", "team" to listOf("td-bob")),
                "workflow" to mutableMapOf("jobs" to listOf(
                    mutableMapOf("cron" to "0 9 * * 1-5", "id" to "bj1", "title" to "Morning scan", "about" to "Reads the forums and drafts replies", "nextRunAt" to at9(1) + 3_600_000L, "last" to mutableMapOf("at" to now - 40 * 60_000, "end" to "report", "text" to "2 new threads")),
                    mutableMapOf("cron" to "0 17 * * 5", "id" to "bj2", "title" to "Weekly summary", "about" to "Sums up the week's leads", "paused" to now - 86_400_000.0),
                )),
                "work" to listOf(
                    mutableMapOf("id" to "w1", "title" to "Reply to the pricing thread", "status" to "progress", "createdAt" to now - 3_600_000, "updatedAt" to now - 600_000),
                    mutableMapOf("id" to "w2", "title" to "List the top 10 forums", "status" to "backlog", "createdAt" to now - 7_200_000, "updatedAt" to now - 7_200_000),
                    mutableMapOf("id" to "w3", "title" to "Draft the intro post", "status" to "done", "createdAt" to now - 86_400_000, "updatedAt" to now - 80_000_000, "doneAt" to now - 80_000_000),
                ))
            events["b1"] = mutableListOf(said("bw1", "Two new threads worth a reply. Drafts are in the work list."))
            // A Bot Bob hands over to the demo person: the takeover card is only theirs (Cards.proposalShown).
            task("b2", "🧾 Ledger", "admin", 6 * 60_000L, "preview" to "Take over 🧾 Ledger?", "pending" to "ask", "asking" to true, "owner" to "td-bob",
                "ownerOffer" to mutableMapOf("to" to "demo", "from" to "td-bob", "at" to now - 6 * 60_000),
                "bot" to mutableMapOf("name" to "Ledger", "team" to listOf("demo")))
            events["b2"] = mutableListOf(
                said("lw1", "Matched 14 card payments with their receipts this week. Two receipts are still missing; I asked the shops."),
                mutableMapOf("id" to "lw3", "at" to 4, "kind" to "ask", "question" to "Take over 🧾 Ledger?",
                    "context" to "Bob hands this Bot over to you. It then runs as you, with your accounts and logins; its cards, approvals and to-dos come to you, and Bob leaves it.",
                    "proposal" to mutableMapOf("kind" to "takeover", "to" to "demo", "from" to "td-bob"),
                    "options" to listOf(option("Take it over", "reply" to "takeover-yes"), option("No", "reply" to "takeover-no")),
                    "links" to listOf<Any>(), "commands" to listOf<Any>()),
            )
        }
        /** The samples every app shares (web/demo.json, read by [sample]): relative times as its `_about` says. */
        @Suppress("UNCHECKED_CAST")
        private fun shareSamples(d: Map<String, Any?>, now: Long) {
            fun objs(k: String, from: Map<String, Any?> = d) = (from[k] as? List<*>).orEmpty().filterIsInstance<MutableMap<String, Any?>>()
            fun num(v: Any?) = (v as? Number)?.toLong()
            val dir = d["dir"] as? String ?: S
            val day0 = now / 86_400_000 * 86_400_000
            val today = java.time.LocalDate.now()
            (d["person"] as? Map<String, Any?>)?.let { p -> (p["id"] as? String)?.let { person = it }; (p["name"] as? String)?.let { personName = it } }
            me["person"] = person; me["name"] = personName
            num(d["workMs"])?.let { workMs = it }
            (d["done"] as? Map<String, Any?>)?.let { done = it }
            (d["workingNow"] as? String)?.let { workingNow = it }
            (d["newTaskNow"] as? String)?.let { newTaskNow = it }
            explain = d["explain"] as? String
            /** `dueInDays` (+ `dueTime`) as the local date (and time) the apps read. */
            fun due(o: Obj) { num(o.remove("dueInDays"))?.let { n -> o["due"] = today.plusDays(n).toString() + ((o["dueTime"] as? String)?.let { "T$it" } ?: "") }; o.remove("dueTime") }
            fun ago(o: Obj, vararg into: String) { num(o.remove("ago"))?.let { a -> for (k in into) o[k] = now - a } }
            fun doneAgo(o: Obj) { num(o.remove("doneAgo"))?.let { o["doneAt"] = now - it } }
            for (t in objs("tasks")) {
                val o: Obj = mutableMapOf("id" to t["id"], "title" to t["title"], "cwd" to dir + (t.remove("folder") ?: ""), "status" to "input", "busy" to false, "pending" to null)
                ago(t, "updatedAt")
                num(t.remove("remindInDays"))?.let { o["remindAt"] = day0 + it * 86_400_000L + 8 * 3_600_000L }
                num(t.remove("pinnedAgo"))?.let { o["pins"] = mutableMapOf("" to now - it) }
                o.putAll(t)
                tasks.add(o)
            }
            (d["events"] as? Map<String, Any?>)?.forEach { (id, list) -> events[id] = (list as? List<*>).orEmpty().filterIsInstance<Obj>().toMutableList() }
            (d["working"] as? Map<String, Any?>)?.forEach { (id, ms) -> num(ms)?.let { workUntil[id] = now + it } }
            groups.addAll(objs("todoGroups"))
            for (t in objs("todos")) { ago(t, "at"); due(t); doneAgo(t); todos.add(t) }
            issueGroups.addAll(objs("issueGroups"))
            issueLabels.addAll(objs("issueLabels"))
            for ((i, x) in objs("issues").withIndex()) {
                ago(x, "at", "updatedAt"); due(x); doneAgo(x)
                x.putAll(mapOf("creator" to person, "order" to i.toDouble(), "done" to (x["status"] == "done")))
                issues.add(x)
                val key = x["key"] as? String ?: continue
                val n = key.substringAfterLast('-').toIntOrNull() ?: continue
                val prefix = key.substringBeforeLast('-')
                if (n > (issueSeq[prefix] ?: 0)) issueSeq[prefix] = n
            }
        }
    }

    /** The card payment of "Renew the domain", asked once when its chat is first read (as login_fill/card_fill would). */
    private fun askToPay(s: State, now: Long) {
        if (s.grants.isNotEmpty()) return
        val shown = mapOf("v" to 2, "kind" to "logins-release", "id" to "demo-pay", "rev" to 1, "person" to "demo", "task" to "Renew the domain",
            "reason" to "Renew example.com for one year", "minutes" to 0, "sites" to listOf("registrar.example"), "vaults" to mapOf("private" to mapOf("name" to "Private")),
            "items" to listOf(mapOf("vault" to "private", "id" to "card1", "title" to "Company Visa", "host" to "registrar.example", "last4" to "4242")),
            "card" to mapOf("amount" to "$12.00", "submit" to true))
        s.grants.add(mutableMapOf("id" to "demo-pay", "taskId" to "t12", "taskTitle" to "Renew the domain", "reason" to "Renew example.com for one year",
            "sites" to listOf("registrar.example"), "items" to listOf(mapOf("vault" to "private", "id" to "card1", "title" to "Company Visa", "host" to "registrar.example")),
            "vaults" to listOf("private"), "minutes" to 0, "state" to "pending", "rev" to 1, "kind" to "card", "amount" to "$12.00", "submit" to true,
            "signText" to encode(shown).toString(), "requestedAt" to now))
    }

    /** Start the demo again from its sample tasks (each time it is opened). */
    fun reset() { synchronized(this) { state = State(System.currentTimeMillis()) } }

    /** One call of the phone listener, answered here: the JSON text the server would send. */
    /** Settings › Sessions: the person's own switches (the demo keeps them with the person). */
    private fun personal(s: State): Map<String, Any?> = mapOf(
        "smartOrder" to (s.me["smartOrder"] ?: false), "bots" to (s.me["bots"] ?: true), "onlyMine" to (s.me["onlyMine"] ?: false),
        "sameTask" to (s.me["sameTask"] ?: false), "quietFyi" to (s.me["quietFyi"] ?: true), "fullContext" to (s.me["fullContext"] ?: false),
        "defaultFolder" to s.me["defaultFolder"],
        // Optional features (PersonalPrefs.developer): the demo shows the Developer parts (folders, places, the model).
        "features" to (s.me["features"] ?: emptyMap<String, Boolean>()), "gitSeen" to true,
    )

    /** Settings › Voice: languages, dictionary and snippets of the demo person. */
    private fun speechPrefs(s: State): Map<String, Any?> = mapOf(
        "languages" to (s.me["speech.languages"] ?: emptyList<String>()), "words" to (s.me["speech.words"] ?: emptyList<Any>()), "snippets" to (s.me["speech.snippets"] ?: emptyList<Any>()),
    )

    fun handle(path: String, method: String, body: String?): String = synchronized(this) {
        val s = state ?: State(System.currentTimeMillis()).also { state = it }
        val now = System.currentTimeMillis()
        finishWork(s, now)
        answerQuestions(s, now)
        val url = path.substringBefore('?')
        val p = url.split('/').filter { it.isNotEmpty() }
        if (method == "GET") {
            return when {
                url == "/api/tasks" && "project=" in path -> path.substringAfter("project=").substringBefore('&').let { want -> encode(s.tasks.filter { s.taskProjects[it["id"]] == want }) }
                url == "/api/tasks" && "archived=none" in path -> encode(s.tasks.filter { it["status"] != "archived" })
                url == "/api/tasks" -> encode(s.tasks)
                url == "/api/projects" -> encode(mapOf("sort" to "folders", "projects" to s.projects, "taskProjects" to s.taskProjects))
                url == "/api/tasks/archive" -> encode(mapOf("tasks" to s.tasks.filter { it["status"] == "archived" }, "next" to null))
                p.size == 3 && p[1] == "tasks" -> encode(s.tasks.firstOrNull { it["id"] == p[2] }
                    ?: throw dev.taskdesk.mobile.api.ApiException(404, tr("No such chat")))
                url == "/api/me" -> encode(s.me)
                url == "/api/models" -> encode(listOf(model("claude", "claude-opus-5-5", "Opus 5.5") + ("isDefault" to true) + ("options" to OPUS_OPTIONS), model("claude", "claude-sonnet-5-5", "Sonnet 5.5")))
                url == "/api/todos" -> encode(mapOf("todos" to s.todos, "groups" to s.groups))
                url == "/api/issues" -> encode(mapOf("issues" to s.issues, "groups" to s.issueGroups, "labels" to s.issueLabels, "people" to listOf(mapOf("id" to s.person, "name" to s.personName)), "me" to s.person))
                url == "/api/bots" -> encode(listOf(mapOf(
                    "id" to "t11", "title" to "Release notes", "spent" to 12.4, "budget" to 50, "budgetState" to "ok", "shipped" to 3,
                    "nextWake" to now + 5 * 3_600_000L, "working" to false,
                    "bot" to mapOf("name" to "Scribe", "face" to "📝", "job" to "Writes the release notes for every merge", "budget" to 50, "level" to 2,
                        "metric" to mapOf("text" to "4 notes this week", "at" to now)),
                ),
                mapOf("id" to "b1", "title" to s.tasks.first { it["id"] == "b1" }["title"], "bot" to s.bot, "spent" to 12.4, "budget" to s.bot["budget"],
                    "budgetState" to "ok", "shipped" to 3, "lastWake" to now - 40 * 60_000, "nextWake" to now + 3_600_000, "aiCost" to 4.2),
                ) + listOfNotNull(s.tasks.firstOrNull { it["id"] == "b2" && it["bot"] != null }?.let { t ->
                    mapOf("id" to "b2", "title" to t["title"], "bot" to s.ledger, "spent" to 3.0, "budget" to s.ledger["budget"], "budgetState" to "ok", "shipped" to 14,
                        "lastWake" to now - 6 * 60_000, "nextWake" to now + 5 * 3_600_000, "needsYou" to (t["ownerOffer"] != null))
                }))
                // The server browser: a profile, so the Chats screen's globe shows; the live view itself is DemoLive.
                url == "/api/browser" -> encode(mapOf("enabled" to true, "profiles" to listOf(mapOf("name" to "demo", "state" to "running"))))
                url == "/api/bug-reports" -> encode(mapOf("sending" to false, "offers" to s.bugOffers, "reports" to s.reports, "repo" to "taskdeskdev/taskdesk", "github" to null))
                url == "/api/accounts" -> encode(listOf(
                    mapOf("id" to "a1", "email" to "alice@example.com", "plan" to "Max", "active" to (s.active == "a1"), "rank" to 0, "checkedAt" to now - 4 * 60_000, "tasks" to listOf(mapOf("id" to "t1", "title" to "Demo")),
                        "usage" to mapOf("fiveHour" to mapOf("pct" to 42, "resetsAt" to now + 2 * 3_600_000), "sevenDay" to mapOf("pct" to 71, "resetsAt" to now + 3 * 86_400_000))),
                    mapOf("id" to "a2", "email" to "team@example.com", "plan" to "Max", "active" to (s.active == "a2"), "rank" to 1,
                        "usage" to mapOf("fiveHour" to mapOf("pct" to 8, "resetsAt" to now + 4 * 3_600_000), "sevenDay" to mapOf("pct" to 23, "resetsAt" to now + 5 * 86_400_000))),
                ))
                url == "/api/people" -> encode(s.people)
                url == "/api/logins" -> logins(s, now)
                url == "/api/connectors/prompt" -> encode(mapOf("prompt" to "Connect " + (CATALOG_TITLES[path.substringAfter("id=", "").substringBefore('&')] ?: "it") + " as a connector for all my agents."))
                url == "/api/logins/summary" -> encode(mapOf("broken" to if (s.stripeKeyOk) 0 else 1))
                url == "/api/providers" -> encode(mapOf("providers" to listOf(mapOf("id" to "claude", "kind" to "claude", "name" to "Claude", "ready" to true, "status" to "ok"))))
                url == "/api/settings/personal" -> encode(personal(s))
                url == "/api/speech/prefs" -> encode(mapOf("prefs" to speechPrefs(s), "appLanguage" to (s.me["language"] ?: "en")))
                url == "/api/settings/favorites" -> encode(mapOf("favorites" to (s.me["favorites"] ?: emptyList<Any>())))
                url == "/api/usage" -> usage(now)
                url == "/api/folders" -> encode(listOf("api", "web-app", "admin", "infra", "docs").mapIndexed { i, d -> mapOf("path" to S + d, "recent" to (i < 2)) })
                url == "/api/places" -> encode(listOf(mapOf("id" to "auto", "name" to "Auto", "default" to true), mapOf("id" to "mac", "name" to "This server", "default" to false, "tasks" to 3, "status" to mapOf("ok" to true, "memAvailableMb" to 41000, "memTotalMb" to 64000)), mapOf("id" to "laptop", "name" to "Your computer", "mac" to true, "default" to false, "tasks" to 1, "status" to mapOf("ok" to true, "memAvailableMb" to 9000, "memTotalMb" to 16000)), mapOf("id" to "build", "name" to "Build server", "ssh" to "ci@build.example.com", "default" to false, "tasks" to 0, "status" to mapOf("ok" to true, "memAvailableMb" to 30000, "memTotalMb" to 32000)), mapOf("id" to "old", "name" to "Old box", "ssh" to "me@old.example.com", "default" to false, "tasks" to 0, "status" to mapOf("ok" to false, "error" to "Not reachable"))))
                url == "/api/mesh" -> encode(mapOf("on" to true, "devices" to listOf(mapOf("id" to "1", "name" to "work-laptop", "ip" to "100.64.0.2", "online" to true), mapOf("id" to "2", "name" to "phone", "kind" to "phone", "ip" to "100.64.0.3", "online" to false, "lastSeen" to "2026-12-01T09:00:00Z"))))
                p.size == 4 && p[1] == "tasks" && p[3] == "events" -> { if (p[2] == "t12") askToPay(s, now); encode(s.events[p[2]] ?: emptyList<Any>()) }
                url == "/api/vault" -> encode(mapOf("logins" to mapOf("person" to "demo", "grants" to s.grants)))
                else -> throw dev.taskdesk.mobile.api.ApiException(404, tr("Not in the demo"))
            }
        }
        val b = parse(body)
        when {
            url == "/api/push" || url == "/api/push/remove" -> return OK
            // An approval decided in the demo: nothing is paid, the task says so.
            p.getOrNull(1) == "vault" && p.getOrNull(2) == "logins" && p.size == 5 -> {
                val g = s.grants.firstOrNull { it["id"] == p[3] } ?: throw dev.taskdesk.mobile.api.ApiException(404, tr("Gone"))
                val ok = p[4] == "approve"
                g["state"] = if (ok) "active" else "denied"
                s.events["t12"]?.add(mutableMapOf("id" to "r${++s.n}", "at" to 6, "kind" to "assistant", "text" to
                    if (ok) "Paid $12.00. example.com now runs until next December. (In the demo nothing is paid.)" else "Not paid. The domain expires on Friday."))
                s.tasks.firstOrNull { it["id"] == "t12" }?.let { it["pending"] = "done"; it["asking"] = false; it["preview"] = if (ok) "Paid $12.00, renewed for a year." else "Not paid."; it["updatedAt"] = now }
                return encode(mapOf("grant" to g))
            }
            url == "/api/settings/working-chip" -> { s.me["workingChip"] = b["on"] == true; return encode(mapOf("on" to s.me["workingChip"])) }
            url == "/api/settings/voice" -> return encode(mapOf("on" to false))
            url == "/api/settings/chat-steps" -> { val m = b["mode"] as? String; s.me["chatSteps"] = m ?: "fold"; s.me["chatStepsSet"] = m; return encode(mapOf("mode" to m, "effective" to s.me["chatSteps"])) }
            url == "/api/settings/personal" -> { b.forEach { (k, v) -> s.me[k] = v }; return encode(personal(s)) }
            url == "/api/speech/prefs" -> { b.forEach { (k, v) -> s.me["speech." + k] = v }; return encode(mapOf("prefs" to speechPrefs(s))) }
            url == "/api/settings/favorites" -> { s.me["favorites"] = b["favorites"] ?: emptyList<Any>(); return encode(mapOf("favorites" to s.me["favorites"])) }
            url == "/api/settings/name" -> { s.me["name"] = (b["name"] as? String)?.trim()?.takeIf { it.isNotEmpty() } ?: s.me["name"]; return encode(mapOf("name" to s.me["name"])) }
            url == "/api/settings/names-in-app-language" -> { s.me["namesInAppLanguage"] = b["on"] == true; return encode(mapOf("on" to s.me["namesInAppLanguage"])) }
            url == "/api/settings/language" -> { s.me["language"] = if (b["language"] == "de") "de" else "en"; return encode(mapOf("language" to s.me["language"])) }
            // Accounts and connectors: the switch and a key change work here; a sign-in page needs a real Taskdesk.
            url == "/api/accounts/switch" -> { s.active = if (b["account"] == "a2") "a2" else "a1"; return OK }
            url.startsWith("/api/accounts/") && url.endsWith("/relogin") -> return OK
            url == "/api/logins/login" -> throw dev.taskdesk.mobile.api.ApiException(400, tr("Signing in again needs a real Taskdesk, not the demo."))
            url == "/api/logins/secret" -> {
                if (b["name"] == "STRIPE_API_KEY") s.stripeKeyOk = true
                return logins(s, now).dropLast(1) + ",\"result\":{\"ok\":true}}"
            }
            // Bug reports: nothing leaves the demo; a sent one shows in the list as kept.
            url == "/api/settings/bug-offers" -> { s.bugOffers = b["on"] == true; return encode(mapOf("on" to s.bugOffers)) }
            url == "/api/bug-reports/preview" -> {
                val text = b["text"] as? String ?: ""
                val title = text.lineSequence().firstOrNull { it.isNotBlank() }?.trim() ?: "Bug" // i18n-ignore: demo data
                val issueUrl = "https://github.com/taskdeskdev/taskdesk/issues/new?title=" + java.net.URLEncoder.encode(title, "UTF-8").replace("+", "%20")
                return encode(mapOf("report" to (b - "screenshot" + mapOf("schema" to "taskdesk.bug-report/1")), "sending" to false, "issue" to mapOf("title" to title, "body" to text, "url" to issueUrl)))
            }
            // Take it to GitHub: a new task as on a real Taskdesk (the demo's agent posts nothing).
            url == "/api/bug-reports/github" -> {
                val text = (b["text"] as? String).orEmpty()
                val t = githubTask(s, now, text)
                s.reports.add(0, mutableMapOf("id" to "demo-${++s.n}", "at" to now, "kind" to (b["kind"] ?: "bug"), "source" to "manual", "status" to "github", "text" to text.take(140), "githubTask" to t))
                return encode(mapOf("ok" to true, "task" to t))
            }
            url == "/api/bug-reports" -> {
                val id = "demo-${++s.n}"
                s.reports.add(0, mutableMapOf("id" to id, "at" to now, "kind" to (b["kind"] ?: "bug"), "source" to "manual", "status" to "kept", "text" to (b["text"] as? String).orEmpty().take(140)))
                return encode(mapOf("id" to id, "status" to "kept", "error" to null))
            }
            url.startsWith("/api/upload") -> return encode(mapOf("path" to "/home/alice/.taskdesk/uploads/" + (path.substringAfter("name=", "file")), "name" to "file", "size" to 0))
            url.startsWith("/api/voice") || url.startsWith("/api/dictate") -> throw dev.taskdesk.mobile.api.ApiException(400, tr("Voice is off in the demo."))
            p.getOrNull(1) == "todos" && p.getOrNull(2) == "groups" -> {
                if (method == "DELETE") { s.groups.removeAll { it["id"] == p.getOrNull(3) }; s.todos.filter { it["group"] == p.getOrNull(3) }.forEach { it["group"] = null }; return OK }
                val g: Obj = mutableMapOf("id" to "g${++s.n}", "name" to (b["name"] as? String).orEmpty(), "color" to "#9f7aea")
                s.groups.add(g)
                return encode(g)
            }
            p.getOrNull(1) == "todos" -> {
                val id = p.getOrNull(2)
                when {
                    method == "DELETE" -> s.todos.removeAll { it["id"] == id }
                    id == null -> s.todos.add((mutableMapOf<String, Any?>("id" to "o${++s.n}", "at" to now) + b).toMutableMap())
                    else -> s.todos.firstOrNull { it["id"] == id }?.putAll(b)
                }
                return OK
            }
            url == "/api/issues" -> {
                val g = s.issueGroups.firstOrNull { it["id"] == b["group"] }
                val prefix = (g?.get("key") as? String) ?: "I"
                val key = "$prefix-${(s.issueSeq[prefix] ?: 0) + 1}".also { s.issueSeq[prefix] = (s.issueSeq[prefix] ?: 0) + 1 }
                val i: Obj = mutableMapOf("id" to "i-$key", "key" to key, "text" to (b["title"] ?: b["text"] ?: ""), "notes" to b["notes"],
                    "status" to (b["status"] ?: "backlog"), "priority" to (b["priority"] ?: 0), "assignee" to b["assignee"], "labels" to (b["labels"] ?: emptyList<String>()),
                    "group" to g?.get("id"), "creator" to s.person, "order" to -(s.issues.size.toDouble()), "at" to now, "updatedAt" to now)
                s.issues.add(0, i)
                return encode(i)
            }
            p.getOrNull(1) == "issues" && p.size == 3 -> {
                val i = s.issues.firstOrNull { it["id"] == p[2] || it["key"] == p[2] } ?: throw dev.taskdesk.mobile.api.ApiException(404, tr("No such issue."))
                for ((k, v) in b) when (k) {
                    "title" -> i["text"] = v
                    "status" -> { i["status"] = v; i["done"] = v == "done"; if (v == "done" || v == "canceled") i["doneAt"] = now }
                    "notes", "priority", "assignee", "group", "labels", "due", "remind" -> i[k] = v
                }
                i["updatedAt"] = now
                return encode(i)
            }
            url == "/api/tasks" -> {
                val prompt = (b["prompt"] as? String).orEmpty().ifBlank { "New chat" } // i18n-ignore: demo data, English like the demo's other tasks
                // The app picks the id (it opens the task at once); the same id again is the same task.
                (b["id"] as? String)?.let { want -> s.tasks.firstOrNull { it["id"] == want }?.let { return encode(it) } }
                val cwd = (b["cwd"] as? String)?.takeIf { it.isNotBlank() && it != "auto" } ?: s.projects.firstOrNull { it["id"] == b["projectId"] }?.get("cwd") as? String ?: (S + "api")
                val t: Obj = mutableMapOf("id" to ((b["id"] as? String) ?: "t${++s.n}"), "title" to prompt.lineSequence().first().take(48), "cwd" to cwd, "incognito" to (b["incognito"] == true),
                    "status" to "working", "busy" to true, "pending" to null, "updatedAt" to now, "now" to mutableMapOf("text" to s.newTaskNow))
                s.tasks.add(0, t)
                (b["projectId"] as? String)?.takeIf { want -> s.projects.any { it["id"] == want } }?.let { s.taskProjects[t["id"] as String] = it }
                s.events[t["id"] as String] = mutableListOf(mutableMapOf("id" to "u${s.n}", "at" to now, "kind" to "user", "text" to prompt, "by" to "person", "mode" to "continue"))
                s.workUntil[t["id"] as String] = now + s.workMs
                return encode(t)
            }
        }
        val t = s.tasks.firstOrNull { it["id"] == p.getOrNull(2) } ?: throw dev.taskdesk.mobile.api.ApiException(404, tr("No such chat"))
        val id = t["id"] as String
        val list = s.events.getOrPut(id) { mutableListOf() }
        fun work() { t.putAll(mapOf("busy" to true, "status" to "working", "pending" to null, "asking" to false, "remindAt" to null, "now" to mutableMapOf("text" to s.workingNow))); s.workUntil[id] = now + s.workMs }
        fun lastDone() = list.lastOrNull { it["kind"] == "done" }
        when (p.getOrNull(3)) {
            // Read or unread for the demo person (server `seen`): only the mark changes, not the task's news time; a newer
            // updatedAt would make the open chat unread again and the app mark it read in an endless loop.
            "seen" -> {
                @Suppress("UNCHECKED_CAST") val seen = (t["seen"] as? Map<String, Any?>)?.toMutableMap() ?: mutableMapOf()
                seen[s.me["person"] as String] = if (b["unread"] == true) -1.0 else now.toDouble()
                t["seen"] = seen
                return OK
            }
            "reply" -> {
                // An offer card's "Fix it on GitHub": the card is answered and a new task takes it to GitHub.
                if (b["text"] == "bug-github") {
                    (b["askId"] as? String)?.let { a -> list.firstOrNull { it["id"] == a }?.set("answered", true) }
                    return encode(mapOf("ok" to true, "newTaskId" to githubTask(s, now, "")))
                }
                (b["askId"] as? String)?.let { a -> list.firstOrNull { it["id"] == a }?.set("answered", true) }
                // A takeover card's buttons (server answerProposal): the Bot changes hands or stays, no agent turn.
                if (b["text"] == "takeover-yes" || b["text"] == "takeover-no") {
                    val no = b["text"] == "takeover-no"
                    if (!no) { t["owner"] = "demo"; s.ledger["team"] = listOf("td-bob") }
                    t["ownerOffer"] = null; t["pending"] = null; t["asking"] = false; t["updatedAt"] = now
                    return OK
                }
                val text = (b["text"] as? String).orEmpty()
                // While the agent works, a message waits until it is read (Send now / Cancel under it).
                val queued = t["busy"] == true && b["mode"] != "wait"
                list.add(mutableMapOf("id" to "u${++s.n}", "at" to now, "kind" to "user", "text" to text, "by" to "person", "mode" to (b["mode"] ?: "continue"), "queued" to (if (queued) true else null)))
                if (b["mode"] != "wait" && !queued) work()
            }
            "next" -> {
                val d = lastDone() ?: return OK
                @Suppress("UNCHECKED_CAST") val steps = d["nextSteps"] as List<Obj>
                val picked = (b["indices"] as? List<*>)?.mapNotNull { (it as? Number)?.toInt() } ?: listOfNotNull((b["index"] as? Number)?.toInt())
                d["chosen"] = picked.firstOrNull(); if (picked.size > 1) d["chosenMany"] = picked
                val labels = picked.mapNotNull { steps.getOrNull(it)?.get("label") as? String }
                list.add(mutableMapOf("id" to "u${++s.n}", "at" to now, "kind" to "user", "by" to "person", "mode" to "continue",
                    "text" to if (labels.size > 1) "Do all of these:\n" + labels.mapIndexed { i, l -> "${i + 1}. $l" }.joinToString("\n") else labels.firstOrNull().orEmpty()))
                work()
            }
            "todo" -> {
                @Suppress("UNCHECKED_CAST") val todos = lastDone()?.get("todos") as? List<Obj>
                val i = (b["index"] as? Number)?.toInt() ?: -1
                todos?.getOrNull(i)?.set("done", b["done"] == true)
                // The task's open and done lists, as the server keeps them (now.ts).
                @Suppress("UNCHECKED_CAST") val open = (t["openTodos"] as? List<Obj>).orEmpty()
                @Suppress("UNCHECKED_CAST") val done = (t["doneTodos"] as? List<Obj>).orEmpty()
                val row = (open + done).firstOrNull { (it["i"] as? Number)?.toInt() == i }
                if (row != null) {
                    t["openTodos"] = open.filter { it !== row } + if (b["done"] == true) emptyList() else listOf(row)
                    t["doneTodos"] = done.filter { it !== row } + if (b["done"] == true) listOf(row.also { it["at"] = now }) else emptyList()
                }
            }
            "bot" -> {
                val info = if (id == "b2") s.ledger else s.bot
                if (b["off"] == true) { t["bot"] = null; t["title"] = (t["title"] as String).substringAfter(' ') }
                else for (k in listOf("name", "face", "job", "budget", "level", "company", "unit", "team", "manager", "notify")) if (k in b) info[k] = b[k]
                @Suppress("UNCHECKED_CAST") (t["bot"] as? MutableMap<String, Any?>)?.let { it["name"] = info["name"]; it["team"] = info["team"]; it["manager"] = info["manager"]; it["notify"] = info["notify"] }
                // Hand it over (an offer; the owner again takes it back), as server handover.ts.
                (b["owner"] as? String)?.let { o -> t["ownerOffer"] = if (o == t["owner"]) null else mutableMapOf("to" to o, "from" to t["owner"], "at" to now) }
            }
            "take-bot" -> {
                // The offer to the demo person: theirs now, or it stays with Bob; the card closes either way.
                if (b["no"] != true) { t["owner"] = "demo"; s.ledger["team"] = listOf("td-bob") }
                t["ownerOffer"] = null; t["pending"] = null; t["asking"] = false
                list.filter { it["kind"] == "ask" && it["answered"] != true }.forEach { it["closed"] = if (b["no"] == true) "Said no" else "Taken over" }
            }
            "pause-job", "resume-job", "run-job" -> {
                @Suppress("UNCHECKED_CAST") val jobs = ((t["workflow"] as? Map<String, Any?>)?.get("jobs") as? List<Obj>).orEmpty()
                val j = jobs.firstOrNull { it["id"] == b["jobId"] }
                when (p[3]) {
                    "pause-job" -> j?.set("paused", now.toDouble())
                    "resume-job" -> j?.set("paused", null)
                    else -> work()
                }
            }
            // "?" on an option, a next step or a stack card (server/cardqaflow.ts askOnCard): the question goes onto the
            // card, nothing is picked, and the demo agent answers into the card a moment later (answerQuestions).
            "explain", "stack-ask" -> {
                val stack = p[3] == "stack-ask"
                val ev = list.firstOrNull { it["id"] == (if (stack) b["stack"] else b["cardId"]) } ?: return OK
                @Suppress("UNCHECKED_CAST") val holder: Obj = if (stack) ((ev["cards"] as? List<Obj>)?.firstOrNull { it["id"] == b["card"] } ?: return OK) else ev
                val i = (b["index"] as? Number)?.toInt()
                @Suppress("UNCHECKED_CAST") val items = (if (ev["kind"] == "done") ev["nextSteps"] else holder["options"]) as? List<Obj>
                val label = i?.let { items?.getOrNull(it)?.get("label") as? String }
                val q = (b["text"] as? String)?.trim().orEmpty().ifEmpty { if (label != null) "Explain \"$label\" before I decide." else "Explain this card before I decide." }
                val qid = "q-${++s.n}"
                @Suppress("UNCHECKED_CAST") val qa = (holder["qa"] as? List<Obj>).orEmpty()
                holder["qa"] = qa + mutableMapOf<String, Any?>("id" to qid, "q" to q, "option" to i, "by" to "demo", "at" to now.toDouble())
                s.answerAt[qid] = now + answerMs
            }
            "archive" -> t.putAll(mapOf("status" to "archived", "pending" to null, "busy" to false, "archivedAt" to now))
            "unarchive" -> t.putAll(mapOf("status" to "input", "pending" to "done", "archivedAt" to null))
            "remind" -> t["remindAt"] = (b["until"] as? Number)?.toLong() ?: (now + 86_400_000)
            "unremind" -> t["remindAt"] = null
            "rename" -> t["title"] = b["title"]
            "priority" -> t["priority"] = if (b["on"] == true) mutableMapOf("at" to now, "until" to (b["minutes"] as? Number)?.let { now + it.toLong() * 60_000 }) else null
            "pin" -> {
                // Single-user keys: the demo person is "".
                @Suppress("UNCHECKED_CAST") val pins = (t["pins"] as? Map<String, Any?>)?.toMutableMap() ?: mutableMapOf()
                if (b["on"] == true) { if (pins[""] == null) pins[""] = now } else pins.remove("")
                t["pins"] = pins
            }
            "model" -> { t["provider"] = b["provider"]; t["model"] = b["model"] }
            "traits" -> t["traits"] = (b["traits"] as? Map<*, *>)?.takeIf { it.isNotEmpty() }
            "stop" -> { t.putAll(mapOf("busy" to false, "status" to "input", "pending" to "stopped", "now" to null)); s.workUntil.remove(id) }
            "resume" -> work()
            "start-now" -> { t["placeWait"] = null; work() }
            "card-command" -> {}
            "send-now" -> { list.firstOrNull { it["id"] == b["eventId"] }?.remove("queued"); work() }
            "cancel-queued" -> list.removeAll { it["id"] == b["eventId"] }
            "place" -> t["place"] = b["place"]
            "compact" -> list.add(mutableMapOf("id" to "c${++s.n}", "at" to now, "kind" to "assistant", "text" to "The chat was compacted. I keep the summary and go on from there."))
        }
        t["updatedAt"] = now
        return OK
    }

    /** The task "Take it to GitHub" starts; its id. */
    private fun githubTask(s: State, now: Long, text: String): String {
        val id = "t${++s.n}"
        val prompt = "Prepare a public GitHub issue with steps to reproduce the bug." + if (text.isBlank()) "" else "\n\n$text"
        s.tasks.add(0, mutableMapOf("id" to id, "title" to "Bug report on GitHub", "cwd" to S + "taskdesk", "status" to "working", "busy" to true,
            "pending" to null, "updatedAt" to now, "now" to mutableMapOf("text" to "Searching for the same issue")))
        s.events[id] = mutableListOf(mutableMapOf("id" to "u${++s.n}", "at" to now, "kind" to "user", "text" to prompt, "by" to "person", "mode" to "continue"))
        s.workUntil[id] = now + s.workMs
        return id
    }

    /** Questions on cards whose time came get the demo agent's answer inside the card. */
    private fun answerQuestions(s: State, now: Long) {
        if (s.answerAt.values.none { it <= now }) return
        @Suppress("UNCHECKED_CAST")
        fun holders(e: Obj): List<Obj> = listOf(e) + ((e["cards"] as? List<Obj>).orEmpty())
        for ((tid, list) in s.events) for (e in list) for (h in holders(e)) {
            @Suppress("UNCHECKED_CAST") val qa = h["qa"] as? List<Obj> ?: continue
            if (qa.none { (s.answerAt[it["id"]] ?: Long.MAX_VALUE) <= now }) continue
            h["qa"] = qa.map { q ->
                val due = s.answerAt[q["id"]]
                if (due == null || due > now) q else {
                    s.answerAt.remove(q["id"])
                    // An option's "?": the shared sample answer (web/demo.json `explain`); a question of one's own: Android's card answer.
                    val option = (q["option"] as? Number)?.toInt()
                    val a = s.explain?.takeIf { option != null }?.replace("{n}", "${option!! + 1}")
                        ?: "In the demo nothing runs, so this is a sample answer. On your own Taskdesk the agent answers your question right here in the card, with a screenshot when that shows it better, and the card stays open until you decide." // i18n-ignore: demo data, English like the shared samples
                    q.toMutableMap().apply { put("a", a); put("aAt", now.toDouble()) }
                }
            }
            s.tasks.firstOrNull { it["id"] == tid }?.set("updatedAt", now)
        }
    }

    /** A task whose demo work is over comes back with a done card, as an agent would. */
    private fun finishWork(s: State, now: Long) {
        for ((id, until) in s.workUntil.toMap()) {
            if (until > now) continue
            s.workUntil.remove(id)
            val t = s.tasks.firstOrNull { it["id"] == id } ?: continue
            if (t["busy"] != true) continue
            // The shared done card (web/demo.json `done`); the bug report's task offers no next steps.
            @Suppress("UNCHECKED_CAST") val steps = (s.done["nextSteps"] as? List<Map<String, Any?>>).orEmpty()
            s.events.getOrPut(id) { mutableListOf() }.add(mutableMapOf(
                "id" to "r${++s.n}", "at" to now, "kind" to "done", "summary" to (s.done["summary"] ?: ""),
                "links" to listOf<Any>(), "todos" to mutableListOf<Obj>(),
                "nextSteps" to if (t["title"] == "Bug report on GitHub") emptyList<Obj>() else steps.map { it.toMutableMap() },
            ))
            t.putAll(mapOf("busy" to false, "status" to "input", "pending" to "done", "now" to null, "preview" to (s.done["preview"] ?: "Done."), "updatedAt" to now)) // i18n-ignore: demo data
        }
    }

    /** Settings › AI cost in the demo: a week of sample numbers (three people, a Claude account on Max, a little
     *  OpenRouter pay per use and a local model). */
    private fun usage(now: Long): String {
        val days = (7 downTo 0).map { i -> java.time.LocalDate.now(java.time.ZoneOffset.UTC).minusDays(i.toLong()).toString() }
        val perUse = listOf(0.2, 0.6, 0.0, 0.9, 0.4, 0.8, 0.3, 0.2)
        // The work per day at API prices: it moves with what was done (the plan's fee would be flat).
        val claude = listOf(31.0, 44.5, 27.2, 52.8, 38.1, 61.4, 22.9, 18.1)
        fun share(id: String, label: String, cost: Double) = mapOf("id" to id, "label" to label, "cost" to cost, "share" to cost / 299.4)
        // Who worked when: each day's work split over the three people, their tokens about 45K per dollar at API prices.
        val split = mapOf("alex" to listOf(0.6, 0.5, 0.0, 0.55, 0.6, 0.5, 0.7, 0.5), "sam" to listOf(0.4, 0.3, 0.6, 0.3, 0.25, 0.35, 0.0, 0.5), "robin" to listOf(0.0, 0.2, 0.4, 0.15, 0.15, 0.15, 0.3, 0.0))
        fun work(id: String, i: Int) = (claude[i] + perUse[i]) * (split[id]?.get(i) ?: 0.0)
        fun person(id: String, label: String, cost: Double) = share(id, label, cost) + ("tokens" to days.indices.sumOf { work(id, it) * 45_000 })
        return encode(mapOf(
            "from" to now - 7 * 86_400_000L, "to" to now, "days" to 7, "scope" to "all",
            "total" to mapOf("cost" to 278.0, "paid" to 50.0, "perUse" to 3.4, "subscriptions" to 46.6, "calls" to 3120, "tokens" to 0),
            "fees" to listOf(mapOf("id" to "a1", "vendor" to "claude", "label" to "Claude subscription", "plan" to "max_20x", "planName" to "Max 20x", "source" to "api", "monthly" to 200.0, "inPeriod" to 46.6)),
            "feesEditable" to true,
            "plans" to mapOf("claude" to mapOf("list" to listOf<Any>(), "fetched" to now, "error" to null, "source" to "claude.com/pricing")),
            "providers" to listOf(
                mapOf("kind" to "claude", "label" to "Claude", "paidAs" to "subscription", "cost" to 46.6, "perUse" to 0.0, "subscriptions" to 46.6, "share" to 0.932, "calls" to 2900, "value" to 270.0),
                mapOf("kind" to "openrouter", "label" to "OpenRouter", "paidAs" to "perUse", "cost" to 3.4, "perUse" to 3.4, "subscriptions" to 0.0, "share" to 0.068, "calls" to 180, "value" to 3.4),
                mapOf("kind" to "ollama", "label" to "Ollama", "paidAs" to "local", "cost" to 0.0, "perUse" to 0.0, "subscriptions" to 0.0, "share" to 0.0, "calls" to 40, "value" to 0.0),
            ),
            "perDay" to days.mapIndexed { i, d ->
                val ids = split.keys.filter { work(it, i) > 0 }
                mapOf("day" to d, "cost" to claude[i] + perUse[i], "byProvider" to mapOf("claude" to claude[i], "openrouter" to perUse[i]),
                    "byPerson" to ids.associateWith { work(it, i) }, "tokensByPerson" to ids.associateWith { work(it, i) * 45_000 })
            },
            "perPerson" to listOf(person("alex", "Alex", 160.0), person("sam", "Sam", 95.4), person("robin", "Robin", 44.0)),
            "perTask" to listOf(share("demo:1", "Fix the login redirect", 120.0), share("demo:2", "Nightly dependency check", 70.0), share("demo:3", "Weekly report for Alex", 50.0),
                share("demo:4", "Release notes 0.4", 30.0), share("demo:5", "Translate the onboarding", 20.0), share("demo:6", "Research vector stores", 9.4)),
            "work" to 299.4,
            "otherAgents" to listOf<Any>(),
        ))
    }

    private const val OK = "{\"ok\":true}"

    /** Settings › Connectors in the demo: one connector of each kind, the Stripe key broken until replaced. */
    private val CATALOG_TITLES = mapOf("google" to "Google Workspace", "ms365" to "Microsoft 365", "slack" to "Slack", "notion" to "Notion", "github" to "GitHub", "linear" to "Linear", "hubspot" to "HubSpot")
    private fun logins(s: State, now: Long): String {
        fun iso(ago: Long) = java.time.Instant.ofEpochMilli(now - ago).toString()
        val stripe = mapOf("service" to "taskdesk", "name" to "STRIPE_API_KEY", "updatedAt" to iso(40 * 86_400_000L),
            "check" to mapOf("ok" to s.stripeKeyOk, "at" to iso(if (s.stripeKeyOk) 0 else 3_600_000L), "detail" to if (s.stripeKeyOk) null else "401 expired key"))
        return encode(mapOf(
            "available" to true,
            "connectors" to listOf(
                mapOf("name" to "github", "kind" to "oauth", "state" to "ok", "canLogin" to true, "group" to "login", "refreshedAt" to iso(2 * 3_600_000L)),
                mapOf("name" to "linear", "kind" to "oauth", "state" to "ok", "canLogin" to true, "group" to "login", "refreshedAt" to iso(26 * 3_600_000L)),
                mapOf("name" to "stripe", "kind" to "key", "state" to "ok", "canLogin" to false, "group" to "key", "keys" to listOf("taskdesk/STRIPE_API_KEY")),
                mapOf("name" to "google-work", "kind" to "google", "state" to "ok", "canLogin" to true, "group" to "account", "email" to "alice@example.com"),
                mapOf("name" to "playwright", "kind" to "local", "state" to "ok", "canLogin" to false, "group" to "server"),
            ),
            "secrets" to listOf(stripe, mapOf("service" to "taskdesk", "name" to "CLOUDFLARE_API_TOKEN", "updatedAt" to iso(9 * 86_400_000L),
                "check" to mapOf("ok" to true, "at" to iso(5 * 3_600_000L)))),
            "broken" to if (s.stripeKeyOk) emptyList<Any>() else listOf(mapOf("kind" to "secret", "id" to "secret:taskdesk/STRIPE_API_KEY", "name" to "STRIPE_API_KEY", "reason" to "The key check failed: 401 expired key")),
            // Connect a service (server/routes/logins.ts `catalogFor`): the catalog's popular services.
            "catalog" to listOf(
                mapOf("id" to "google", "title" to "Google Workspace", "about" to "Gmail, Calendar, Drive, Docs, Sheets", "connected" to "google-work"),
                mapOf("id" to "ms365", "title" to "Microsoft 365", "about" to "Outlook mail and calendar, OneDrive, To Do", "connected" to null),
                mapOf("id" to "slack", "title" to "Slack", "about" to "Read, search and post messages as you", "connected" to null),
                mapOf("id" to "notion", "title" to "Notion", "about" to "Search, read and edit pages and databases", "connected" to null),
                mapOf("id" to "github", "title" to "GitHub", "about" to "Repos, issues, pull requests and Actions", "connected" to "github"),
                mapOf("id" to "linear", "title" to "Linear", "about" to "Issues, projects and cycles", "connected" to "linear"),
                mapOf("id" to "hubspot", "title" to "HubSpot", "about" to "Contacts, deals and companies", "connected" to null),
            ),
        ))
    }
    private fun model(provider: String, id: String, label: String) = mapOf("provider" to provider, "id" to id, "label" to label)

    private fun parse(body: String?): Map<String, Any?> {
        if (body.isNullOrBlank()) return emptyMap()
        val e = runCatching { kotlinx.serialization.json.Json.parseToJsonElement(body) }.getOrNull() as? JsonObject ?: return emptyMap()
        return e.mapValues { plain(it.value) }
    }

    private fun plain(e: JsonElement): Any? = when (e) {
        is JsonNull -> null
        is JsonPrimitive -> if (e.isString) e.contentOrNull else e.booleanOrNull ?: e.longOrNull ?: e.doubleOrNull
        is JsonArray -> e.map { plain(it) }
        is JsonObject -> e.mapValues { plain(it.value) }
    }

    private fun encode(v: Any?): String = json(v).toString()
    private fun json(v: Any?): JsonElement = when (v) {
        null -> JsonNull
        is String -> JsonPrimitive(v)
        is Number -> JsonPrimitive(v)
        is Boolean -> JsonPrimitive(v)
        is Map<*, *> -> JsonObject(v.entries.associate { (k, x) -> k.toString() to json(x) })
        is List<*> -> JsonArray(v.map { json(it) })
        else -> JsonPrimitive(v.toString())
    }
}

/** Opus's options as the server sends them (web/modeloptions.ts claudeOptions): Reasoning, Fast Mode, Ultracode. */
private val OPUS_OPTIONS = listOf(
    mapOf("id" to "effort", "label" to "Reasoning", "type" to "select", "native" to "medium", "promptInjectedValues" to listOf("ultrathink"), // i18n-ignore: the server's words
        "options" to listOf("low" to "Low", "medium" to "Medium", "high" to "High", "xhigh" to "Extra High", "max" to "Max", "ultrathink" to "Ultrathink") // i18n-ignore: the server's words
            .map { (id, label) -> mapOf("id" to id, "label" to label) + (if (id == "medium") mapOf("isDefault" to true) else emptyMap()) }),
    mapOf("id" to "fastMode", "label" to "Fast Mode", "type" to "boolean", "description" to "Faster output, uses more of your limits"), // i18n-ignore: the server's words
    mapOf("id" to "ultracode", "label" to "Ultracode", "type" to "boolean", "description" to "Extra high effort plus multi-agent workflows"), // i18n-ignore: the server's words
)
