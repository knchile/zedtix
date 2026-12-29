-- ZedTix schema. Safe to run repeatedly: every statement is idempotent.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE,
  phone         text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS events (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organiser_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  slug         text NOT NULL UNIQUE,
  title        text NOT NULL,
  description  text NOT NULL DEFAULT '',
  venue        text NOT NULL,
  city         text NOT NULL,
  starts_at    timestamptz NOT NULL,
  image_url    text,
  status       text NOT NULL DEFAULT 'draft',                -- draft | pending | published | rejected
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS events_status_starts_idx ON events (status, starts_at);
CREATE INDEX IF NOT EXISTS events_organiser_idx ON events (organiser_id);

-- Event approval. New organisers' events wait in 'pending' until an admin approves them.
-- An approved organiser (users.approved_at set) can publish later events directly.
ALTER TABLE users ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
ALTER TABLE events ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_status_check;
ALTER TABLE events ADD CONSTRAINT events_status_check CHECK (status IN ('draft', 'pending', 'published', 'rejected'));
CREATE INDEX IF NOT EXISTS events_pending_idx ON events (submitted_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS ticket_types (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name         text NOT NULL,
  price        integer NOT NULL CHECK (price >= 0),      -- whole kwacha, 0 = free
  quantity     integer NOT NULL CHECK (quantity >= 1),
  reserved     integer NOT NULL DEFAULT 0,               -- paid + held for pending payments
  sort         integer NOT NULL DEFAULT 0,
  CHECK (reserved <= quantity)
);
CREATE INDEX IF NOT EXISTS ticket_types_event_idx ON ticket_types (event_id);
ALTER TABLE ticket_types DROP CONSTRAINT IF EXISTS ticket_types_price_check;
ALTER TABLE ticket_types ADD CONSTRAINT ticket_types_price_check CHECK (price >= 0);

CREATE TABLE IF NOT EXISTS orders (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id     uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  reference    text NOT NULL UNIQUE,
  buyer_name   text NOT NULL,
  buyer_phone  text NOT NULL,
  buyer_email  text,
  subtotal     integer NOT NULL,
  fee          integer NOT NULL,
  total        integer NOT NULL,
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'expired')),
  provider_ref text,
  provider_msg text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  paid_at      timestamptz
);
CREATE INDEX IF NOT EXISTS orders_event_idx ON orders (event_id, status);
CREATE INDEX IF NOT EXISTS orders_pending_idx ON orders (status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  order_id       uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  ticket_type_id uuid NOT NULL REFERENCES ticket_types(id) ON DELETE CASCADE,
  qty            integer NOT NULL CHECK (qty >= 1),
  unit_price     integer NOT NULL,
  PRIMARY KEY (order_id, ticket_type_id)
);

CREATE TABLE IF NOT EXISTS tickets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text NOT NULL UNIQUE,
  order_id       uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  event_id       uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  ticket_type_id uuid NOT NULL REFERENCES ticket_types(id) ON DELETE CASCADE,
  checked_in_at  timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tickets_order_idx ON tickets (order_id);
CREATE INDEX IF NOT EXISTS tickets_event_idx ON tickets (event_id);

-- Accounts for buyers too, ticket emails, password resets (Dec 2026)
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ticket_email_sent_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ticket_email_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS ticket_email_error text;
-- Sale alert to the event host and ZedTix admins, sent once per paid order.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS sale_alert_sent_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS sale_alert_attempts integer NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id);
CREATE INDEX IF NOT EXISTS orders_email_idx ON orders (lower(buyer_email));

CREATE TABLE IF NOT EXISTS auth_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('reset', 'verify')),
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_tokens_user_idx ON auth_tokens (user_id, purpose, created_at);

-- Ticket upgrades (Dec 2026). An upgrade is its own small order: the buyer pays the price
-- difference (plus fee) and, once paid, the listed tickets move to the dearer type, keeping
-- their codes. order_items holds the target type so the usual hold/release logic covers it.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'purchase';
ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_kind_check;
ALTER TABLE orders ADD CONSTRAINT orders_kind_check CHECK (kind IN ('purchase', 'upgrade'));
ALTER TABLE orders ADD COLUMN IF NOT EXISTS parent_order_id uuid REFERENCES orders(id) ON DELETE CASCADE;
CREATE TABLE IF NOT EXISTS upgrade_items (
  order_id     uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  ticket_id    uuid NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  from_type_id uuid NOT NULL REFERENCES ticket_types(id) ON DELETE CASCADE,
  to_type_id   uuid NOT NULL REFERENCES ticket_types(id) ON DELETE CASCADE,
  price_diff   integer NOT NULL CHECK (price_diff > 0),
  applied_at   timestamptz,
  PRIMARY KEY (order_id, ticket_id)
);
CREATE INDEX IF NOT EXISTS upgrade_items_ticket_idx ON upgrade_items (ticket_id);
CREATE INDEX IF NOT EXISTS orders_parent_idx ON orders (parent_order_id) WHERE parent_order_id IS NOT NULL;

ALTER TABLE ticket_types ADD COLUMN IF NOT EXISTS on_sale boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS payouts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  amount      integer NOT NULL CHECK (amount > 0),
  method      text NOT NULL,
  reference   text,
  note        text,
  paid_at     timestamptz NOT NULL DEFAULT now(),
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payouts_event_idx ON payouts (event_id, paid_at);
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS deducted integer NOT NULL DEFAULT 0;
ALTER TABLE payouts DROP CONSTRAINT IF EXISTS payouts_deducted_check;
ALTER TABLE payouts ADD CONSTRAINT payouts_deducted_check CHECK (deducted >= 0);
ALTER TABLE payouts ADD COLUMN IF NOT EXISTS receipt_sent_at timestamptz;
