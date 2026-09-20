import express, { Request, Response } from 'express';
import { redisConnection, cacheGet, cacheSet, cacheDel, checkRateLimit } from './redis';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import pool from './db';
import dotenv from 'dotenv';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import cookieParser from 'cookie-parser';

dotenv.config();

const app = express();
const port = process.env.PORT || 4000;
const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_fallback_key';

const AUCTIONS_LIST_TTL = 10;
const AUCTION_DETAIL_TTL = 10;

const BID_RATE_LIMIT = 5;
const BID_RATE_WINDOW = 10;

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: 'http://localhost:5173', // Matches your modern Vite frontend port
        methods: ['GET', 'POST'],
        credentials: true
    }
});

app.use(cors({ origin: 'http://localhost:5173', credentials: true }));
app.use(express.json());
app.use(cookieParser());

// --- WebSocket Setup ---
io.on('connection', (socket) => {
    console.log(`🔌 New client connected: ${socket.id}`);
    socket.on('disconnect', () => {
        console.log(`🔌 Client disconnected: ${socket.id}`);
    });
});

// ==========================================
// PHASE 3: AUTHENTICATION SYSTEM
// ==========================================

app.post('/register', async (req: Request, res: Response) => {
    const { name, email, password } = req.body;
    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        // Matches: uid (auto), name, email, password_hash
        await pool.query(
            'INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)',
            [name, email, hashedPassword]
        );
        res.status(201).json({ message: 'User registered successfully!' });
    } catch (error: any) {
        console.error('Registration Error:', error.message);
        res.status(500).json({ error: 'Registration failed.' });
    }
});

app.post('/login', async (req: Request, res: Response) => {
    const { email, password } = req.body;
    try {
        // Matches: email and password_hash
        const result = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
        if (result.rows.length === 0) return res.status(401).json({ error: 'Invalid credentials.' });

        const user = result.rows[0];
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) return res.status(401).json({ error: 'Invalid credentials.' });

        // Matches your user primary key: user.uid
        const token = jwt.sign({ userId: user.uid }, JWT_SECRET, { expiresIn: '1h' });

        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            maxAge: 3600000
        });

        res.status(200).json({ message: 'Logged in successfully!' });
    } catch (error: any) {
        console.error('Login Error:', error.message);
        res.status(500).json({ error: 'Login failed.' });
    }
});

// ==========================================
// PHASE 3: AUCTION & BID ENDPOINTS
// ==========================================

// Fetch ongoing auctions joined with their artwork data and highest bid
app.get('/api/auctions', async (req: Request, res: Response) => {
    const cacheKey = 'auctions:list';

    try {
        const cached = await cacheGet(cacheKey);

        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.status(200).json(cached);
        }

        const queryText = `
            SELECT 
                a.auction_id,
                art.title,
                art.image_url,
                a.e_time,
                a.status,
                COALESCE(MAX(b.bid_price), a.s_price) AS current_bid
            FROM auctions a
            JOIN artworks art ON a.artwork_id = art.artwork_id
            LEFT JOIN bids b ON a.auction_id = b.auction_id
            WHERE a.status = 'ongoing'
            GROUP BY a.auction_id, art.title, art.image_url, a.e_time, a.status, a.s_price
            ORDER BY a.s_time DESC;
        `;

        const result = await pool.query(queryText);

        await cacheSet(cacheKey, result.rows, AUCTIONS_LIST_TTL);

        res.setHeader('X-Cache', 'MISS');
        return res.status(200).json(result.rows);

    } catch (error: any) {
        console.error("❌ Database query error:", error.message);
        return res.status(500).json({ error: 'Failed to fetch auctions.' });
    }
});

// Fetch detailed single auction info
app.get('/api/auctions/:id', async (req: Request, res: Response) => {
    const { id } = req.params;
    const cacheKey = `auction:${id}`;

    try {
        const cached = await cacheGet(cacheKey);

        if (cached) {
            res.setHeader('X-Cache', 'HIT');
            return res.status(200).json(cached);
        }

        const queryText = `
            SELECT 
                a.auction_id,
                art.title,
                art.image_url,
                a.s_price,
                a.e_time,
                a.status,
                COALESCE(MAX(b.bid_price), a.s_price) AS current_bid
            FROM auctions a
            JOIN artworks art ON a.artwork_id = art.artwork_id
            LEFT JOIN bids b ON a.auction_id = b.auction_id
            WHERE a.auction_id = $1
            GROUP BY a.auction_id, art.title, art.image_url, a.s_price, a.e_time, a.status;
        `;

        const result = await pool.query(queryText, [id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Auction not found.' });
        }

        await cacheSet(
            cacheKey,
            result.rows[0],
            AUCTION_DETAIL_TTL
        );

        res.setHeader('X-Cache', 'MISS');
        return res.status(200).json(result.rows[0]);

    } catch (error: any) {
        console.error("❌ Detail query error:", error.message);
        return res.status(500).json({ error: 'Failed to fetch auction details.' });
    }
});

// Post a new bid
app.post('/api/bids', async (req: Request, res: Response) => {
    const { auction_id, bid_price, bidder_uid } = req.body;

    try {
        // Limit each bidder to 5 bids every 10 seconds
        const rateLimit = await checkRateLimit(
            `ratelimit:bid:${bidder_uid}`,
            BID_RATE_LIMIT,
            BID_RATE_WINDOW
        );

        res.setHeader('X-RateLimit-Remaining', rateLimit.remaining.toString());

        if (!rateLimit.allowed) {
            return res.status(429).json({
                error: 'Too many bids. Please wait before bidding again.'
            });
        }

        await pool.query(
            'INSERT INTO bids (auction_id, bidder_uid, bid_price) VALUES ($1, $2, $3)',
            [auction_id, bidder_uid, bid_price]
        );

        // The bid changed the auction data, so invalidate stale cache
        await cacheDel(
            'auctions:list',
            `auction:${auction_id}`
        );

        io.emit('new_bid', {
            auction_id,
            bid_price,
            bidder_uid
        });

        return res.status(201).json({
            message: 'Bid placed successfully!'
        });

    } catch (error: any) {
        console.error('Bid error:', error.message);
        return res.status(400).json({
            error: error.message || 'Failed to place bid.'
        });
    }
});

// ==========================================
// PHASE 4: THE BACKGROUND WORKER
// ==========================================

setInterval(async () => {
    try {
        // Matches: status, e_time, and returns auction_id
        const result = await pool.query(`
            UPDATE auctions 
            SET status = 'ended' 
            WHERE status = 'ongoing' AND e_time < NOW()
            RETURNING auction_id;
        `);
        
if (result.rowCount && result.rowCount > 0) {
    console.log(`[Worker] Closed ${result.rowCount} expired auction(s).`);

    const keysToInvalidate = [
        'auctions:list',
        ...result.rows.map(row => `auction:${row.auction_id}`)
    ];

    await cacheDel(...keysToInvalidate);

    result.rows.forEach(row => {
        io.emit('auction_ended', {
            auction_id: row.auction_id
        });
    });
}
    } catch (error: any) {
        console.error('[Worker] Error updating auction statuses:', error.message);
    }
}, 60000);

redisConnection.then(() => {
    server.listen(port, () => {
        console.log(`🚀 Server is up and running on http://localhost:${port}`);
        console.log(`⏱️  Background worker active.`);
        console.log(`🔴 Redis connected.`);
    });
});