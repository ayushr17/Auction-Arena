import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { io } from 'socket.io-client';

interface AuctionDetail {
  auction_id: string;
  title: string;
  image_url: string;
  start_price: number;
  current_highest_bid: number | null;
  e_time: string;
  status: string;
}

const AuctionDetail: React.FC = () => {
  const { id } = useParams<{ id: string }>(); // Grabs the auction UUID from the browser URL
  const [auction, setAuction] = useState<AuctionDetail | null>(null);
  const [bidPrice, setBidPrice] = useState<string>('');
  const [timeLeft, setTimeLeft] = useState<string>('Calculating...');
  const [error, setError] = useState<string>('');
  const [success, setSuccess] = useState<string>('');

  // 1. Fetch initial auction details from the API
  const fetchAuctionDetails = async () => {
    try {
      const response = await axios.get(`http://localhost:4000/api/auctions/${id}`);
      setAuction(response.data);
    } catch (err) {
      setError('Failed to load auction details. Is the backend awake?');
    }
  };

  useEffect(() => {
    fetchAuctionDetails();

    // 2. Connect to the WebSocket Server
    const socket = io('http://localhost:4000');

    // Listen for live bid broadcasts
    socket.on('new_bid', (data: { auction_id: string; bid_price: number }) => {
      if (data.auction_id === id) {
        setAuction((prev) =>
          prev ? { ...prev, current_highest_bid: data.bid_price } : null
        );
        setSuccess('A new bid was just placed live!');
      }
    });

    // Listen for live auction closure from the background worker
    socket.on('auction_ended', (data: { auction_id: string }) => {
      if (data.auction_id === id) {
        setAuction((prev) => (prev ? { ...prev, status: 'ended' } : null));
      }
    });

    // Clean up websocket connection when the user leaves the page
    return () => {
      socket.disconnect();
    };
  }, [id]);

  // 3. The Local Countdown Timer
  useEffect(() => {
    if (!auction) return;

    if (auction.status === 'ended') {
      setTimeLeft('Auction Closed');
      return;
    }

    const timer = setInterval(() => {
      const endTime = new Date(auction.e_time).getTime();
      const now = new Date().getTime();
      const difference = endTime - now;

      if (difference <= 0) {
        setTimeLeft('Auction Closed');
        setAuction((prev) => (prev ? { ...prev, status: 'ended' } : null));
        clearInterval(timer);
      } else {
        const days = Math.floor(difference / (1000 * 60 * 60 * 24));
        const hours = Math.floor((difference % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
        const minutes = Math.floor((difference % (1000 * 60 * 60)) / (1000 * 60));
        const seconds = Math.floor((difference % (1000 * 60)) / 1000);

        setTimeLeft(`${days}d ${hours}h ${minutes}m ${seconds}s`);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [auction]);

  // 4. Handle Submitting a New Bid
  const handleBidSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const numericBid = Number(bidPrice);
    if (!bidPrice || isNaN(numericBid)) {
      setError('Please enter a valid numeric bid value.');
      return;
    }

    try {
      // Send the bid. withCredentials ensures the HttpOnly JWT cookie is passed along
      await axios.post(
        'http://localhost:4000/api/bids',
        { auction_id: id, bid_price: numericBid },
        { withCredentials: true }
      );

      setSuccess('Your bid was successfully transmitted!');
      setBidPrice('');
    } catch (err: any) {
      // Handles validation errors triggered directly by the PostgreSQL database constraints
      setError(err.response?.data?.error || 'Failed to place your bid.');
    }
  };

  if (error && !auction) return <div style={{ color: 'red', padding: '20px' }}>{error}</div>;
  if (!auction) return <div style={{ padding: '20px' }}>Loading spectacular artwork...</div>;

  return (
    <div style={{ padding: '20px', maxWidth: '700px', margin: '0 auto', fontFamily: 'sans-serif' }}>
      <a href="/" style={{ textDecoration: 'none', color: '#0070f3' }}>← Back to Dashboard</a>
      
      <h1 style={{ marginTop: '15px' }}>{auction.title}</h1>
      
      {auction.image_url && (
        <img 
          src={auction.image_url} 
          alt={auction.title} 
          style={{ width: '100%', maxHeight: '450px', objectFit: 'cover', borderRadius: '8px' }} 
        />
      )}

      <div style={{ backgroundColor: '#f5f5f5', padding: '20px', borderRadius: '8px', margin: '20px 0' }}>
        <h3>Time Remaining: <span style={{ color: auction.status === 'ended' ? '#666' : '#d32f2f' }}>{timeLeft}</span></h3>
        <p>Starting Price: <strong>${auction.start_price}</strong></p>
        <p style={{ fontSize: '1.2rem' }}>
          Current Highest Bid: <strong style={{ color: '#2e7d32' }}>${auction.current_highest_bid || auction.start_price}</strong>
        </p>
      </div>

      {auction.status !== 'ended' ? (
        <form onSubmit={handleBidSubmit} style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <input
            type="number"
            value={bidPrice}
            onChange={(e) => setBidPrice(e.target.value)}
            placeholder={`Enter more than $${auction.current_highest_bid || auction.start_price}`}
            style={{ padding: '10px', fontSize: '1rem', flexGrow: 1, borderRadius: '4px', border: '1px solid #ccc' }}
          />
          <button 
            type="submit" 
            style={{ padding: '10px 20px', fontSize: '1rem', backgroundColor: '#2e7d32', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
          >
            Place Bid
          </button>
        </form>
      ) : (
        <div style={{ padding: '10px', backgroundColor: '#ffebee', color: '#c62828', textAlign: 'center', borderRadius: '4px', fontWeight: 'bold' }}>
          Bidding is closed for this item.
        </div>
      )}

      {error && <p style={{ color: '#c62828', marginTop: '15px', fontWeight: 'bold' }}>❌ {error}</p>}
      {success && <p style={{ color: '#2e7d32', marginTop: '15px', fontWeight: 'bold' }}>🎉 {success}</p>}
    </div>
  );
};

export default AuctionDetail;