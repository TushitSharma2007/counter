-- Orders from Zomato and Swiggy are paid to the platform and settled to the café later, so they are
-- neither cash, UPI nor card at this counter. Its own migration: a new enum value can't be used in
-- the one that adds it.
alter type public.payment_mode add value if not exists 'online';
