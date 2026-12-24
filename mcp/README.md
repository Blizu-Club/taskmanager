# Task tracker MCP server

Lets Claude work with the team task tracker from a chat: see what is blocked, open a task with
its history, create tasks, take them, move them to review and leave comments.

```
Claude Desktop / Claude Code ──stdio──> tasktracker MCP server ──HTTPS──> tracker REST API ──> PostgreSQL
```

The server does not connect to the database. It uses the same REST API as the website, so every
change made from Claude is validated the same way, lands in the task history under a real user
and sends the usual Telegram notification to the team.

## Tools

| Tool | What it does | Changes data |
|---|---|---|
| `board_summary` | Per project: counts by status, overdue, critical, returned for fixing, waiting for review, not paid yet, blocked, free to take | no |
| `list_tasks` | Filters by project, stage, status, priority, category, assignee (`me` works), free/ready, text search | no |
| `get_task` | One task: description, links, pull requests and their state, full history and comments | no |
| `create_task` | New task; the tracker gives it the next key (`TT-23`) | yes |
| `update_task` | Changes only the fields passed, with a comment for a status change if needed; reports what actually changed | yes |
| `take_task` | Assigns the task to the server's user; refuses if it is blocked or someone else took it | yes |
| `comment_task` | Adds a comment | yes |

There is no delete tool on purpose: deleting stays in the web interface, for admins only.

Tasks are referred to by key: `PM-41`, `TT-7`. The old Cyrillic `ПМ-41` finds `PM-41` too.

## Example

> **You:** What's burning in the marketplace project?
>
> **Claude** *(calls `board_summary`)*: 44 tasks, 43 of them new. The bottleneck is PM-41
> "Project skeleton": it has been in review since Dec 8, and 41 tasks are blocked, most of them
> waiting for it directly or through PM-43. Only two tasks can be taken right now: PM-99 and PM-2.
>
> **You:** Take PM-99 and add a comment that I'll start tomorrow.
>
> **Claude** *(calls `take_task`, then `comment_task`)*: Done. PM-99 is yours and in progress;
> the team got the comment in Telegram.

## Setup

Node.js 20 or newer.

```bash
cd mcp
npm install
```

The server reads three environment variables:

| Variable | Meaning |
|---|---|
| `TRACKER_URL` | Tracker address. Default `https://tasktracker.blizu.club` |
| `TRACKER_LOGIN` | Tracker user the server acts as. Without it the server only reads |
| `TRACKER_PASSWORD` | That user's password |

Changes are made as this user: the history shows their name. Give each person their own login
rather than sharing one.

### Claude Code

```bash
claude mcp add tasktracker \
  -e TRACKER_LOGIN=your-login -e TRACKER_PASSWORD=your-password \
  -- node /full/path/to/TaskTrecker/mcp/src/index.js
```

### Claude Desktop

Settings → Developer → Edit Config, then add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "tasktracker": {
      "command": "node",
      "args": ["C:\\Projects\\TaskTrecker\\mcp\\src\\index.js"],
      "env": {
        "TRACKER_LOGIN": "your-login",
        "TRACKER_PASSWORD": "your-password"
      }
    }
  }
}
```

Restart Claude Desktop; the tools appear under the tools button in the chat box.

## Demo tracker

A separate copy of the tracker with a small product team's board (12 tasks, three users,
overdue, blocked and free tasks), for trying the server without touching real data:

```bash
node demo/setup.mjs           # build, start on http://127.0.0.1:8095 and seed
node demo/setup.mjs --reset   # back to the starting board
node demo/setup.mjs --down    # stop and delete the demo data
```

It prints a ready Claude Desktop config block for the demo. Passwords are generated on the
first run and kept in `demo/.env`, which is not committed. Deadlines are counted from the day
you run it, so the board always has something overdue and something due soon.

## Tests

```bash
npm test
```

Unit tests cover key parsing, task text and the summary. The end-to-end test starts the
real server over stdio, connects to a tracker and walks a task from creation to review; it
creates tasks, so point it only at a disposable tracker:

```bash
TRACKER_E2E=1 TRACKER_URL=http://127.0.0.1:8091 TRACKER_LOGIN=... TRACKER_PASSWORD=... npm test
```

## Files

- `src/index.js` — entry point: reads the environment and connects over stdio
- `src/server.js` — the tools and their input schemas
- `src/client.js` — REST client: login, session cookie, one retry when the session expires
- `src/tasks.js` — key parsing and the text the model reads
- `demo/` — demo tracker: Docker Compose, a proxy config and the seed script
