import React from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import HomeDashboard from './HomeDashboard';
import AuctionDetail from './AuctionDetail';

const App: React.FC = () => {
  return (
    <Router>
      <div style={{ minHeight: '100vh', backgroundColor: '#fafafa' }}>
        <header style={{ backgroundColor: '#222', color: 'white', padding: '15px', textAlign: 'center' }}>
          <h1 style={{ margin: 0, fontSize: '1.5rem' }}>🔨 Live Auction Arena</h1>
        </header>
        
        <Routes>
          <Route path="/" element={<HomeDashboard />} />
          <Route path="/auction/:id" element={<AuctionDetail />} />
        </Routes>
      </div>
    </Router>
  );
};

export default App;