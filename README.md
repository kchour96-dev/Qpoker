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
Host the server behind HTTPS and set that URL as the bot's Mini App URL.

## Not done yet
Telegram initData verification, reconnecting, joining mid-hand, rate limits, Telegram Stars, boss ladder, Steamworks, installer packaging.

## Leaderboard
Stored in leaderboard.json. Names are not verified yet, and hosts without a persistent disk erase it on restart.
