-- Adds currencies.locale. Rebuilt rather than altered, as migrate() describes,
-- so the stored statement keeps the column's comment.
CREATE TABLE currencies_copy (code TEXT NOT NULL PRIMARY KEY, stored_decimals INTEGER NOT NULL) STRICT;
INSERT INTO currencies_copy SELECT code, stored_decimals FROM currencies;
DROP TABLE currencies;

CREATE TABLE currencies (
  -- This table stores the currencies used in the database, along with how many decimals each
  -- currency is to store. Common currencies are already added to this table (think USD, EUR, etc).
  -- Exotic currencies will need to be added (think BTC, DOGE).

  -- Currency code. Example: USD, EUR, BTC, etc.
  code              TEXT NOT NULL PRIMARY KEY CHECK (code <> ''),

  -- Number of stored decimals. Any amount that uses this currency will be multiplied by these many
  -- decimal places. For example, this value is 2 for USD (two decimal places). The amount $16.79
  -- will be stored as 1679.
  -- Note that if this value is updated, all existing amounts must also be updated.
  stored_decimals   INTEGER NOT NULL CHECK (stored_decimals >= 0),

  -- Optional. By default the browser's locale is used for currency amount formatting (digit
  -- grouping, separators, symbol). Setting this will force any amount that uses this currency to
  -- be formatted in the provided locale. To be set to a BCP 47 tag, e.g. en-US, ja-JP.
  locale            TEXT CHECK (locale <> '')
) STRICT;

INSERT INTO currencies (code, stored_decimals) SELECT code, stored_decimals FROM currencies_copy;
DROP TABLE currencies_copy;

-- The currencies whose home locales group digits in lakhs and crores (Indian and Nepalese
-- rupees, the taka, the ngultrum). en-IN rather than each one's
-- own locale, which writes the digits and symbol in its own script (Devanagari, Bengali, Tibetan).
UPDATE currencies SET locale = 'en-IN' WHERE code IN ('INR', 'NPR', 'BDT', 'BTN');
