# Backups

Every night at about 3 am, GitHub Actions copies the live database (logins, cafés, bills, stock,
everything) and keeps each copy for 90 days. The job is `.github/workflows/backup.yml`.

The repository is public, so the copy is encrypted before it is stored. Only the private key opens
it, and that key is on the seller's PC, not in the repository:

    C:\Users\<you>\.counter-backup\backup-private-key.pem

**Keep a second copy of that file somewhere safe** (a USB drive, or a password manager). Without
it, no backup can be opened by anyone. Never commit it or send it to anyone.

## Set it up (once)

1. Supabase dashboard, your project, **Connect**, **Session pooler**. Copy the address. It looks
   like `postgresql://postgres.<project>:[YOUR-PASSWORD]@<region>.pooler.supabase.com:5432/postgres`.
2. Put the database password in place of `[YOUR-PASSWORD]`. If you don't have it, reset it under
   **Project Settings, Database**; use only letters and digits. Counter doesn't use this password,
   so resetting it stops nothing.
3. GitHub, the repository, **Settings, Secrets and variables, Actions, New repository secret**.
   Name: `SUPABASE_PROD_DB_URL`. Value: the address from step 2.
4. GitHub, **Actions, Nightly database backup, Run workflow**. It should turn green in a few
   minutes, with a `counter-backup-…` file at the bottom of the run.

Until step 3 is done the job fails every night. That is on purpose: a backup that isn't happening
must not look fine.

## Open a backup

Download the file from a run and unzip it. In Git Bash, in that folder:

    openssl cms -decrypt -inform DER -binary -in counter-backup.cms \
      -inkey ~/.counter-backup/backup-private-key.pem -out backup.tar.gz
    tar -xzf backup.tar.gz

This gives `roles.sql`, `schema.sql` and `data.sql`. They hold every café's data in the clear:
delete them when you are done.

## Restore

Restore into a **new, empty** Supabase project, never over the live one.

1. Make the project and copy its Session pooler address, as above.
2. In the folder with the three files (Docker running):

       docker run --rm -i -v "$(pwd -W):/b" postgres:17 psql "<new address>" \
         --single-transaction -v ON_ERROR_STOP=1 -f /b/roles.sql -f /b/schema.sql -f /b/data.sql

3. Deploy the functions (`pnpm exec supabase functions deploy`) and set their secrets again:
   Supabase secrets are not in the backup.
4. Point the website and the GitHub secrets at the new project's address and keys.

## Checked

11 Dec 2026: a backup of the local database was encrypted, opened and restored into an empty
database. Every table had the same number of rows, with the same access policies, triggers,
functions, indexes and sales total. The same day, the first real backup was downloaded, opened and
restored into a local database, and every row in the file came back. Do this again after big schema
changes.

Supabase updates its own sign-in tables (`auth`) over time. A copy of Supabase older than the live
one, such as the one on this PC, refuses a few of them ("column … does not exist"). A newly made
project is up to date, so restore there.
