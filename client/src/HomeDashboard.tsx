import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';

interface Auction {
  auction_id: string; // Changed to match your UUID setup
  title: string;
  image_url: string;
  current_bid: number;
  e_time: string;
  status: string;
}

export default function HomeDashboard() {
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    axios.get('http://localhost:4000/api/auctions')
      .then((response) => {
        setAuctions(response.data);
        setLoading(false);
      })
      .catch((err) => {
        setError('Failed to load auctions. Is the backend running?');
        setLoading(false);
      });
  }, []);

  if (loading) return <div>⏳ Loading live auctions...</div>;
  if (error) return <div style={{ color: 'red' }}>❌ {error}</div>;

  return (
    <div>
      <h2>🔥 Trending & Ongoing Auctions</h2>
      {auctions.length === 0 ? (
        <p>No active auctions right now. Check back later!</p>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '20px' }}>
          {auctions.map((auction) => (
            <div 
              key={auction.auction_id} 
              style={{ border: '1px solid #ccc', padding: '15px', borderRadius: '8px', background: '#f9f9f9' }}
            >
              {auction.image_url && <img src={auction.image_url} alt={auction.title} style={{ width: '100%', height: '150px', objectFit: 'cover', borderRadius: '4px' }} />}
              <h3>{auction.title}</h3>
              <p><strong>Current Bid:</strong> ${auction.current_bid}</p>
              <p><small>Ends: {new Date(auction.e_time).toLocaleString()}</small></p>
              
              <Link to={`/auction/${auction.auction_id}`}>
                <button style={{ width: '100%', padding: '8px', cursor: 'pointer', background: '#007bff', color: 'white', border: 'none', borderRadius: '4px' }}>
                  View & Place Bid
                </button>
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}