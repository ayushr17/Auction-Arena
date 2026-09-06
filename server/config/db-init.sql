-- Enable the extension to auto-generate unique UUIDs
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Users Table
CREATE TABLE users (
    uid UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    artist_role VARCHAR(50) DEFAULT 'none'
);

-- 2. Artworks Table
CREATE TABLE artworks (
    artwork_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    artist_id UUID REFERENCES users(uid),
    title VARCHAR(255) NOT NULL,
    image_url TEXT,
    start_price DECIMAL(10, 2) NOT NULL
);

-- 3. Auctions Table
CREATE TABLE auctions (
    auction_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    artwork_id UUID REFERENCES artworks(artwork_id),
    s_time TIMESTAMP NOT NULL,
    e_time TIMESTAMP NOT NULL,
    s_price DECIMAL(10, 2) NOT NULL,
    e_price DECIMAL(10, 2),
    status VARCHAR(50) DEFAULT 'future'
);

-- 4. Bids Table
CREATE TABLE bids (
    bid_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    auction_id UUID REFERENCES auctions(auction_id),
    bidder_uid UUID REFERENCES users(uid),
    bid_price DECIMAL(10, 2) NOT NULL,
    bid_time TIMESTAMP DEFAULT NOW()
);

-- TRIGGER 1: Prevent bidding if the auction isn't active
CREATE OR REPLACE FUNCTION check_auction_status_before_bid()
RETURNS TRIGGER AS $$
BEGIN
    -- Check if the auction's status is 'ongoing'
    IF (SELECT status FROM auctions WHERE auction_id = NEW.auction_id) != 'ongoing' THEN
        RAISE EXCEPTION 'Cannot place bid: Auction is not ongoing.';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_check_auction_status
BEFORE INSERT ON bids
FOR EACH ROW EXECUTE FUNCTION check_auction_status_before_bid();


-- TRIGGER 2: Ensure new bid is higher than the current highest bid
CREATE OR REPLACE FUNCTION validate_bid_price_func()
RETURNS TRIGGER AS $$
DECLARE
    current_max DECIMAL(10, 2);
    starting_price DECIMAL(10, 2);
BEGIN
    -- Lock the auction row first. Any other transaction bidding on the
    -- SAME auction has to wait here until this transaction commits or rolls back.
    PERFORM 1 FROM auctions WHERE auction_id = NEW.auction_id FOR UPDATE;

    SELECT MAX(bid_price) INTO current_max FROM bids WHERE auction_id = NEW.auction_id;

    IF current_max IS NULL THEN
        SELECT s_price INTO starting_price FROM auctions WHERE auction_id = NEW.auction_id;
        current_max := starting_price;
    END IF;

    IF NEW.bid_price <= current_max THEN
        RAISE EXCEPTION 'Bid must be strictly greater than the current highest bid or starting price.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_validate_bid_price
BEFORE INSERT ON bids
FOR EACH ROW EXECUTE FUNCTION validate_bid_price_func();
