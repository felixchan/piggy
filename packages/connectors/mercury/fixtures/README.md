# Mercury recordings: shaped from Mercury's documentation, not yet recorded

The owner has no Mercury sandbox token yet, so every reply here is written
by hand from Mercury's API documentation as it read on 2026-10-30: the paths, field names and status words are Mercury's; the ids,
names, amounts and dates are made up. Two shapes aren't in what was read,
and are guesses marked as such in `src/client.ts`: the fields of a
`request-send-money` reply (read as `requestId` or `id`, `status`, and
`transactionId` once approved), and whether a completed invite fills
`recipientId` (`invite-completed.json` fills it; the client also finds the
recipient by the invite's `contactEmail`). Error bodies are illustrative.
The rehearsal's first sandbox calls replace each with a real recording.
