# Backup of the Studio database on Windows

One private file on your own computer, and the proof that it can be restored. The script reads the live database, restores
the copy into a throwaway database on the same computer, compares both, locks the file and removes everything else. If one
step is not right it says `STOPPED` and keeps nothing. About 15 minutes the first time, most of it the installation.

Never type a password in a chat, in a command or in a file. Only the black window of the script asks for them.

## Before the first time

1. **PostgreSQL 17**, from [postgresql.org/download/windows](https://www.postgresql.org/download/windows/), the
   installer by EDB. Take version **17**, not 18: the live database is 17, and the script compares like with like. Keep "PostgreSQL
   Server" and "Command Line Tools"; pgAdmin and Stack Builder are not needed. The installer asks for a password of its
   own: a new one, **not** the Supabase one. You will not need it for this.
   It leaves a PostgreSQL service running on the computer. That is harmless; when you need no more backups, remove it in
   Settings, Apps.
2. **The Supabase certificate:** Supabase, the project, Database, Settings, "SSL Configuration", "Download certificate".
   Leave it in Downloads. With it the script checks that it talks to Supabase before it sends the password
   ([Supabase: connecting](https://supabase.com/docs/guides/database/connecting-to-postgres)).
3. **The database password.** Supabase never shows it again. Look in your password manager first. Only if it is lost, and
   when you decide so yourself: "Reset database password" on the same page. Studio and its engine do not use it; any
   other tool that signs in to the database directly stops until it has the new one.
4. **The script:** the file `dhiti-backup-windows.zip` from Claude in this chat (the same files as
   `marketing/supabase` on the branch `studio-v8`). Right click the ZIP, Properties, tick "Unblock" if it is there, OK. Then "Extract All", to a folder
   outside OneDrive.
5. The disk should be locked with BitLocker or "Device encryption" (Settings, Privacy & security). While the script
   works, an unlocked copy is on the disk for a minute, readable by you only. It is deleted at the end, but deleting
   is not shredding.

## Make the backup

1. Double click `owner-backup.cmd`. Not "as administrator". If Windows shows "Windows protected your PC", step 4 above
   was skipped.
2. It asks for the connection line. Supabase, "Connect", "Session pooler": copy the line that starts with
   `postgresql://`. `[YOUR-PASSWORD]` stays in it as it is. Right click pastes.
3. Type the database password. Only stars show.
4. Choose a password for the file, 12 characters or more, and save it in your password manager **now**. Without it nobody can
   open the file, also not Supabase or Claude.

Good is:

```
ok: 38 tables and 10 kinds of rules are the same in the restored copy
ok: backup saved in C:\Users\...\dhiti-backup\dhiti-....dump.enc
ok: no unlocked copy is left on this computer
```

The three `ok` lines may go into the chat, nothing else: not the file, not its `.check.txt`, no password. It must be 38
tables before the v8 database step, and 42 after it.

## Check it again, on any later day

Drop the `.enc` file on `owner-backup-check.cmd` and type the file password. Good is `ok: the backup opens and restores`.
It does not connect to the live database at all. Keep the `.check.txt` file beside the backup: it holds counts and hashes,
no records, and the check needs it. Do this once before the v8 database step.

## When it says STOPPED

| It says | Do this |
| --- | --- |
| PostgreSQL 17 ... was not found | Step 1. Another version does not count |
| the database password is not right | Type it again; paste with a right click, not Ctrl+V |
| the server could not be proved | Download the certificate again. Do not go on without it |
| no answer; a firewall or VPN ... | Try another network, or switch the VPN off |
| Something changed in the database | Run it again |
| The restored copy is not the same | It names the part. Keep that text, and the database step waits |
| NOT CLEAN | Restart the computer, then delete the folder it names |

**Closed the window, or the computer went off, while it worked?** Then an unlocked copy is still in `dhiti-backup\work`. Start
the script again straight away: the first thing it does is remove that. Ctrl+C is safe: it cleans up by itself.

A letter such as é or अ in your Windows user name can make PostgreSQL stop. Then unpack the ZIP to `C:\dhiti`, open a
Command Prompt and run:

```bat
C:\dhiti\owner-backup.cmd -Folder C:\dhiti-backup
```

## What is in it, and a real restore

It has the `public` part: every table, row, function and rule of Studio. It does **not** have the sign-in accounts and
their trigger, the 3 storage rules, the 4 scheduled jobs, the secrets, or the files in the storage bucket.

The script can restore only into the throwaway database it has just made. There is no switch for the live one. If the live data is ever
lost: a **new** Supabase project, never over the old one, with Claude preparing the steps and you typing the password.
First the undo that deletes nothing (`tests/soft-off.sql`).

Delete the `.enc` file when the release is settled, or after 30 days: it holds contact records, and a deletion request in
the live database does not reach a file.

## How far this is tested

On made-up data, in PowerShell 7 on Linux, with PostgreSQL 16 in place of 17, typed into a real terminal
(`tests/owner-backup-windows-test.py`): a good copy; wrong password; wrong certificate; a copy that lost a row or a rule; a
change meanwhile; a failed restore; a damaged file; Ctrl+C; a cut-off try; refused folders and connection lines; no password in
any command, file or on the screen. The file also opens with plain `openssl`, without the script.

**Not tested:** a real Windows computer (PowerShell 5.1, folder rights through `icacls`, the `.cmd` files, the Windows
build of PostgreSQL), and the live database. Every one of these ends in `STOPPED` or a visible error if it does not work;
nothing is sent and nothing live is changed.
