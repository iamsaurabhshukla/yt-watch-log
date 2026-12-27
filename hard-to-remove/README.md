# Making the lock hard to get around (Windows)

No extension can stop its own removal. A folder loaded with "Load unpacked" can always be removed.

1. A trusted person creates an ADMINISTRATOR account and keeps its password. You use a STANDARD account.
2. They import `1-close-private-windows.reg`. Check `brave://policy` after restarting Brave.
3. For real removal protection: publish this extension on the Chrome Web Store as "Unlisted" (one-time developer fee),
   put its ID into `2-force-install-from-web-store.reg`, and have the trusted person import it. Brave then shows it as
   installed by the administrator and it cannot be removed or switched off. Download a backup first and remove the
   unpacked copy: the store copy starts empty, so restore the backup and start the lock again.
4. Uninstall other browsers, or have the trusted person block them. Your phone is not covered.

`9-undo.reg` reverses steps 2 and 3.
