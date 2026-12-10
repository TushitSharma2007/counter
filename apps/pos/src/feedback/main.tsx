// The page a customer opens from the QR on their bill. Its own small entry: it loads none of the
// POS, needs no sign-in and keeps nothing on their phone.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { FeedbackPage } from './FeedbackPage.tsx';
import '../styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing from feedback.html');

createRoot(root).render(
  <StrictMode>
    <FeedbackPage orderId={new URLSearchParams(location.search).get('b') ?? ''} />
  </StrictMode>,
);
