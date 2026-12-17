import { Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import RequireAuth from './components/RequireAuth'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Scan from './pages/Scan'
import Device from './pages/Device'
import Batch from './pages/Batch'
import History from './pages/History'
import Receipt from './pages/Receipt'
import Impact from './pages/Impact'
import Evaluation from './pages/Evaluation'
import RecyclerDesk from './pages/RecyclerDesk'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={<Login />} />
        <Route path="/impact" element={<Impact />} />
        <Route path="/evaluation" element={<Evaluation />} />
        <Route path="/receipt/:code" element={<Receipt />} />
        <Route path="/scan" element={<RequireAuth><Scan /></RequireAuth>} />
        <Route path="/scan/:scanId" element={<RequireAuth><Batch /></RequireAuth>} />
        <Route path="/device/:id" element={<RequireAuth><Device /></RequireAuth>} />
        <Route path="/devices" element={<RequireAuth><History /></RequireAuth>} />
        <Route path="/recycler" element={<RequireAuth><RecyclerDesk /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
