# AI token budget — every Anthropic call Forge makes

All calls go from the phone straight to `api.anthropic.com/v1/messages` (`js/ai.js` → `stream()`), streamed, with the
owner's own API key. Nothing else in the app talks to Anthropic.

**How the numbers were made.** `dev/test-ai-tokens.mjs` seeds two states, mocks the API and captures the exact request
body for every interaction:

- *rich*: 8 weeks of data. That is 24 lift sessions plus 6 cardio sessions, a full food diary every day (9 entries a day),
  ~48 weigh-ins, weekly tape measurements, readiness, sleep and resting HR, 3 coach-memory facts and an 8-message chat
  history from earlier days.
- *minimal*: a profile, a plan and one weigh-in.

Run it with `NODE_PATH=$(npm root -g) node dev/test-ai-tokens.mjs --report`.

- **Measured by the harness**: request bytes, structure, which blocks are cached and the image pixel size.
- **Estimated**: token counts. Text counts are chars ÷ 3.5. Short-key JSON usually tokenizes a bit worse than that and
  plain prose a bit better, so expect ±15%. Image tokens use Anthropic's `ceil(w/28)·ceil(h/28)` formula, which is exact
  for a given size.
- **Assumed**: output length, including low-effort thinking: coach 350, describe 500, photo 350, plan 2200, review 450
  tokens. No real API call was made because there is no key in the dev environment.
- `usage.cache_read_input_tokens` has never been observed live. The first real chat follow-up should show it.

Prices are Anthropic list prices per million tokens (Dec 2026): input, output, cache read, 5-minute cache write.

| Model | Input | Output | Cache read | 5-min cache write |
|---|---|---|---|---|
| Haiku 5.5 | $0.10 | $0.50 | $0.01 | $0.125 |
| Sonnet 5.5 | $2 | $10 | $0.10 | $2.50 |
| Opus 5.5 | $4 | $20 | $0.20 | $5 |

The minimum cacheable prefix for all three models is 512 tokens. A cache write costs 1.25× input and a read costs 0.1×
(0.05× on Sonnet/Opus 5.5), so with the 5-minute TTL a cached prefix pays off from the second request that re-reads it
within 5 minutes.

## Inventory (after)

| Call | Trigger | Model | max_tokens | effort / thinking | Instructions | Tools | User data (rich / minimal) | Caching | ≈ input tokens, rich (minimal) |
|---|---|---|---|---|---|---|---|---|---|
| Coach chat (`chat`, kind `chat`) | user sends a message | user's choice (default Haiku 5.5) | 1500 | low / adaptive (model default) | 3.4K chars ≈ 970 tok (incl. data-key legend) | propose_changes, save_memory, get_details ≈ 600 tok | 6.1K chars ≈ 1.7K tok / ≈ 0.5K | 3 breakpoints: tools+instructions (≈1.6K tok), + data block (≈3.3K tok), last user turn | **3.3K** (2.2K) |
| Follow-up in the same chat | user | same | 1500 | low | same | same | same + earlier turns of the last 3 h | reads breakpoints 1–3 | 3.4K, of which ≈3.3K at cache-read price |
| History question → `get_details` | the model asks for it | same | 1500 | low | same | same | + tool result (one exercise's history ≈ 230 tok; capped at 9K chars) | round 2 re-reads the cache | 3.3K + 3.6K (2nd request mostly cache reads) |
| "Ask coach" on an exercise (`kind: explain`) | user taps a question | user's choice | 1000 | low | same | same (≈600 tok) | that exercise, its last 6 sessions, best, this week's target, alternatives and plan ≈ 1.2K chars | 3 breakpoints (instructions shared with chat) | **2.1K** (1.9K) |
| Weekly review (`weeklyAuto`, kind `review`) | **automatic**, auto mode only | user's choice | 1500 | low | same | propose_changes, save_memory ≈ 390 tok (no lookups) | like chat, last 8 days of logs and workouts ≈ 5.8K chars | none (one-shot) | **3.1K** (skipped: no training) |
| AI plan build (`buildPlan`) | user (or onboarding opt-in) | user's choice | 6000 | medium | coach rules + plan rules ≈ 1.2K tok | create_plan ≈ 400 tok | profile, targets, memory, current plan, bests, full allowed library (id\|name\|equip\|pattern\|muscle) ≈ 5.6K chars | 1 breakpoint (re-read only if the plan fails validation and is retried) | **3.2K** (3.2K) |
| Describe a meal (`describeMeal`) | user | **Haiku 5.5** (setting: same as coach) | 1400 | low | rules ≈ 1.0K tok | log_described_meal ≈ 460 tok | the typed words + ≤ 40 food-list candidates from a local search (20 for the sample) | none (one-shot) | **1.5K** |
| Correction of that estimate | user | same | 1400 | low | same | same | + previous estimate as `[name, g, kcal, P, C, F]` rows + correction | none | **1.6K** |
| Meal photo (`snapMeal`) | user | **Haiku 5.5** (setting) | 1100 | low | ≈ 200 tok | log_meal_estimate ≈ 310 tok | photo ≤ 784 px (4:3 → 784×588 = **588 image tok**); no food list | none (one-shot) | **1.1K** |

Nothing calls the API at load or resync. The only automatic call is the weekly review, and it runs only when all of these
are true:

- auto mode is on and a key is set
- the device is online
- the plan week is new and the last review was at least 6 days ago
- there are ≥ 3 weigh-ins
- at least one workout was logged since the last review

The review is marked done before the call, so a failure does not loop. The harness asserts all of this, plus zero
requests after a reload and a `visibilitychange`.

## Before → after

Harness numbers, rich state, Haiku 5.5. Costs use the output assumptions above for both columns. The old meal estimates
ran at effort `medium`, so their real output was probably larger than assumed, which understates the saving.

| Call | Input tok before → after | Cached prefix before → after | max_tokens before → after | Cost/call Haiku | Sonnet 5.5 | Opus 5.5 |
|---|---|---|---|---|---|---|
| Coach question (new chat) | 10,034 → **3,321** | 9,568 → 3,312 | 4000 → 1500 | 0.142¢ → 0.059¢ | 2.84¢ → 1.18¢ | 5.67¢ → 2.36¢ |
| Follow-up | 10,130 → 3,418 | read | 4000 → 1500 | 0.033¢ → 0.022¢ | 0.56¢ → 0.40¢ | 1.12¢ → 0.81¢ |
| Ask coach (exercise) | 10,058 → **2,056** | 9,568 → 1,927 | 4000 → 1000 | 0.139¢ → 0.040¢ | 2.79¢ → 0.81¢ | 5.58¢ → 1.62¢ |
| Weekly review | 9,627 → **3,084** | 9,568 → none | 4000 → 1500 | 0.143¢ → 0.053¢ | 2.85¢ → 1.07¢ | 5.71¢ → 2.13¢ |
| Describe a meal | 4,189 → **1,520** | 4,156 (written, never re-read) → none | 3000 → 1400 | 0.077¢ → 0.040¢ | 1.55¢ → (Haiku) 0.040¢ | 3.09¢ → (Haiku) 0.040¢ |
| Meal photo | 4,467 → **1,107** (image 1,036 → 588) | 3,423 → none | 3000 → 1100 | 0.071¢ → 0.029¢ | 1.42¢ → (Haiku) 0.029¢ | 2.83¢ → (Haiku) 0.029¢ |
| AI plan build | 9,851 → **3,248** | 9,842 → 3,238 | 8000 → 6000 | 0.23¢ → 0.15¢ | 4.7¢ → 3.0¢ | 9.3¢ → 6.0¢ |

In the minimal state the coach question was already small (2.7K → 2.2K). Most of what remains is the instructions and
tool definitions, which are cached.

**Typical month.** One coach question, 3 described meals and 1 photo a day, plus one plan build in total. Rich state, no
follow-ups:

| Coach model | Before | After (estimates on the coach model) | After (default: estimates on Haiku 5.5) |
|---|---|---|---|
| Haiku 5.5 | $0.13 + 0.2¢ plan | **$0.06** + 0.15¢ plan | $0.06 |
| Sonnet 5.5 | $2.67 + 4.7¢ | $1.25 + 3.0¢ | **$0.40** + 3.0¢ |
| Opus 5.5 | $5.33 + 9.3¢ | $2.50 + 6.0¢ | **$0.75** + 6.0¢ |

On Haiku 5.5, output now costs about as much as input (350 output tokens = 0.018¢ against 3.3K input written to cache
= 0.041¢). Shorter replies matter, so the coach prompt asks for "usually under 150 words".

## What changed, and why

1. **Context per call type** (`buildContext(s, kind)`).
   - Before: every coach-type call sent the whole history. That was 40 workouts with every set, 90 days of daily logs,
     7 days of food diary, all weigh-ins and the full exercise library as objects with long keys (≈ 8.7K tokens).
   - Now the coach gets a summary:
     - profile and targets
     - situation flags and 14-day nutrition averages
     - weight as weekly averages plus monthly averages before that
     - first and latest tape measurements
     - 14 daily rows, food diary for today and yesterday
     - the last 3 workouts
     - bests for exercises in the plan
     - the plan, and the allowed library as ids grouped by movement pattern
   - Keys are short and explained once in the cached instructions. Data uses arrays and rounded numbers, with no
     empty fields.
   - "Ask coach" sends only that exercise. The plan build sends no daily logs. Meal estimates send nothing about
     training.
2. **On-demand detail** (`get_details` tool). When a question needs more (every set, one exercise's full history,
   food diary or daily logs further back, all weigh-ins or measurements), the coach fetches just that part.
   - The second request re-reads the cached prefix at 10% (5% on Sonnet/Opus), so a history question costs about
     1.3× a normal one instead of every question costing 3×.
   - Capped at 2 lookups and 3 requests per question. The harness checks this against a mock that never stops asking.
   - Settings › "Let the coach look up history" off = summary only, no tool.
   - The automatic weekly review never gets the tool.
3. **Conversation replay.** Only the current session is replayed: turns from the last 3 h, at most 8. Older assistant
   replies are cut to 1,200 chars, and tool and proposal payloads are never replayed.
   - Before, the last 16 messages were replayed even if they were from previous days. Their cache had long expired, so
     they were paid at full price.
   - Lasting facts live in coach memory, which is always sent.
4. **Caching only where it is re-read.**
   - Coach chat and Ask coach: 3 of the 4 allowed breakpoints, all on byte-stable content.
     - tools + instructions (shared by chat, Ask coach and later turns)
     - the data block (stable within a chat session; its only date is `today`)
     - the last user turn
   - Every prefix is above the 512-token minimum: ≈1.6K tokens for tools + instructions alone, and 1.9–3.3K with data.
   - A new chat with no follow-up pays the write premium: +0.25 × 3.3K tokens = 0.01¢ on Haiku and 0.4¢ on Opus. It
     breaks even when about 28% of chats get a follow-up or lookup within 5 minutes. A lookup round always re-reads, so
     caching stays on.
   - Describe, photo and weekly review are one-shot calls minutes to hours apart, so they carry **no** breakpoint. The
     old 4.5K-token food database written to cache on every meal estimate was a pure 25% surcharge.
   - The plan build keeps one breakpoint because its validation retry re-reads it.
5. **Food list for meal estimates.**
   - The full 358-line list (≈ 2.9K tokens) is replaced by ≤ 40 candidates found on the phone by local search for the
     words typed. The sample meal gives 20 lines, including steak, baked potato, butter, Caesar salad and wings.
   - The model still estimates anything that is not in the list. The list only links plain foods to the database, and
     the phone re-checks each link (energy density within ±30%).
   - Photos send no list at all. Items are matched by name on the phone with the same check. "Grilled chicken breast"
     → chkb, "White rice" → ricew, "Garlic sauce (toum)" → toum; implausible matches are rejected.
6. **Photo size.** The long edge is ≤ 784 px (was 1024): 784×588 = 28×21 = 588 image tokens, against 1,036 at 1024×768.
   That is still enough to tell foods, plate and cutlery apart, and it is the smallest round size where an ordinary
   phone photo of a plate stays legible. Accuracy was not measured on real photos.
7. **Model, effort, max_tokens.**
   - Model:
     - Meal estimates default to Haiku 5.5, which is 20–40× cheaper than Sonnet/Opus. The setting "Meal estimates use:
       Coach model" switches them to the coach model.
     - The coach chat and plan build keep the user's chosen model.
   - Effort:
     - `low` for chat, Ask coach, review and estimates (was `medium` for estimates).
     - `medium` for the plan build.
     - Thinking stays adaptive. It cannot be disabled on Opus 5.5 and needs `between_tools` on Sonnet 5.5, so effort is
       the lever.
   - `max_tokens` is a cap, not a cost. It is set just above the longest realistic answer, because a truncated tool call
     costs a whole retry: chat 1500, Ask coach 1000, describe 1400, photo 1100, plan 6000.
8. **Retries and duplicates.**
   - Automatic retries (max 2) happen only for HTTP 429/529/5xx, connect timeouts, or an overloaded/server error event
     before the model produced any content.
   - There is no retry after content started, and none on an idle timeout once the stream is open, because the request
     may still be running and billed.
   - Identical meal-estimate requests within 10 minutes (double tap, or back and "Estimate" again) reuse the first
     answer.
   - The coach send button is ignored while an answer streams. The Ask-coach and photo sheets abort the request when
     closed.
9. **Honest usage display.**
   - Settings shows per-feature estimates computed from the request bodies the app would send right now (same builders
     as the real calls) and a "typical month" figure.
   - It also shows a **"Used this month"** counter fed only from the `usage` fields Anthropic returns:
     - input, cache-read, cache-write and output tokens and the cost, per feature
     - the previous month
     - all-time totals, with a Reset button
   - Stopped or failed answers that produced content are counted too.

## Regression test

`dev/test-ai-tokens.mjs` fails if any of the following happens:

- A request type exceeds its token budget (rich state, chars ÷ 3.5 + image tokens): chat 4200, follow-up 5200,
  history-lookup round 6200, Ask coach 2600, describe 2400, correction 2900, photo 2300, plan 7500, weekly 4200.
- A `max_tokens` cap is raised, or a call has more than 4 breakpoints.
- A one-shot call carries a cache write, or a coach prefix falls below the cacheable minimum.
- Effort is not `low` where expected, or the photo exceeds 600 image tokens.
- An automatic call happens at load, twice in a week, or without training.
- A mocked reply no longer turns into the same items, plan or answer.
- Coach memory disappears from the context.
- Training data leaks into meal estimates.
- The usage counter or the Settings block breaks.
