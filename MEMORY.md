# Product decisions

- Journey history: every new tab/session starts fresh and never restores the last search or cloud journey. Only an in-tab trip to Find the Root and back keeps the working walk.
- Signing in restores shared settings only; it does not resume a previous walk.
- Starting a new seed archives the current walk. Ending a session (tab close, unload, or backgrounding) saves the walk to history immediately via a keepalive insert.
- Keep the active session path separate from timestamped archived walks. History is accessed from the account button and offers separate View and Resume actions; View shows the seed, dates, and visited verses without changing the active walk. Archiving never overwrites the active cloud state.
