# Cross-Cut Hold'em (prototype)

    npm install
    npm test
    npm start      # http://localhost:8080, open 4 to 6 tabs

- shared/   message and view types
- server/   engine (deck, betting, side pots, evaluator, table) and WebSocket server
- client/   Canvas web client
- desktop/  Electron window
- test/     engine tests

## Rules as implemented
- Blinds 10/20 and a preflop betting round (assumed; not in the spec).
- A locked rank is dead everywhere: hole cards, board and kickers.
- Timeout: check, else fold. Discard timeout cuts the lowest card.
- Empty stacks refill to 1000 play chips at the next hand.

- Dealing with fewer than 5 players fills the seats with bots, marked 🤖.

## Telegram
The Cloudflare Worker deployment serves the game over HTTPS and supports its WebSocket multiplayer server.

1. Install Node.js and run `npm install`.
2. Run `npx wrangler@4 login` and authenticate with your Cloudflare account.
3. Run `npm run build` and `npx wrangler@4 deploy`. The build creates the `public/` assets directory required by Workers.
4. Use the `workers.dev` URL printed by Wrangler as your bot's Main Mini App URL in @BotFather.

The Cloudflare Worker keeps active rooms in memory, so a deployment or instance restart ends those games. Leaderboard results are saved in Durable Object storage.

## Not done yet
Telegram initData verification, reconnecting, joining mid-hand, rate limits, Telegram Stars, boss ladder, Steamworks, installer packaging.

## Leaderboard
Stored in leaderboard.json. Names are not verified yet, and hosts without a persistent disk erase it on restart.
