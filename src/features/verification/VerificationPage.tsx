import { useNavigate } from 'react-router';
import { VerificationWizard } from './VerificationWizard';

export default function VerificationPage() {
  const navigate = useNavigate();
  return (
    <VerificationWizard onComplete={() => { navigate('/app/trust'); }} />
  );
}