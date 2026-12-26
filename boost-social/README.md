# Boost Social

A social media agent dashboard for Boost Oxygen: it drafts posts, holds them for approval,
schedules them and sorts incoming messages.

## Start

Needs Node 20.12 or newer.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm start
```

Open http://localhost:4100 for the animated agent headquarters (it starts as a labelled demo; press Live data for real activity).
The controls are at http://localhost:4100/app. Add `ANTHROPIC_API_KEY` to `.env` to have Claude write the drafts.

## How the loop runs
With autopilot on (the default), the app keeps the next 7 days filled, drafts for Instagram,
Facebook, TikTok and LinkedIn, screens each draft (one automatic rewrite), schedules and publishes.
Posts it cannot safely send wait in Approvals. The kill switch stops drafting and publishing.

## Not connected yet
- No platform is connected. In test mode nothing is sent. With `PUBLISH_WEBHOOK_URL`, due posts
  are POSTed to that webhook, and your Zapier or Make flow does the actual posting. **With autopilot
  on, that happens with no approval step.**
- Instagram, TikTok and YouTube need a photo or video link (Settings). Images and video are not generated.
- Comments arrive by hand or through Zapier/Make (see HOSTING.md). There are no platform analytics, market or search signals.
- On your own computer it has no sign-in. To run it online 24/7 with a password, see HOSTING.md.
- The claim check is a keyword screen, not legal advice.
