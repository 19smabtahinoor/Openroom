import { Route, Routes } from 'react-router-dom';
import Home from './pages/Home';
import Room from './pages/Room';
import { SsoCallback } from './lib/auth';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/sso-callback" element={<SsoCallback />} />
      <Route path="/:code" element={<Room />} />
    </Routes>
  );
}
