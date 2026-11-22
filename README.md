# Spendy2

An end-to-end encrypted personal finance tracker.

## Usage

The first step is to create an account on https://spendy2.com

```sh
git clone https://github.com/radiantly/spendy2.git
cd spendy2

# Install dependencies
npm ci

# Login with your username and password
npm run init-session
# This creates a gitignored workspace directory called `User Data (<username>)`
# Note that all scripts are interactive by default, but can be called with command line parameters instead

# Download the latest version of the database. If one does not exist, creates an empty one
npm run pull-database

# You can now add transactions to `User Data (<username>)/database.sqlite3`
# How you do this is up to you

# Upload the changes
npm run push-database
```
