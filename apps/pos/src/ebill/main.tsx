// The customer's bill on their phone, from the link sent on WhatsApp. Its own small entry, like
// the rating page: it loads none of the POS, needs no sign-in and keeps nothing on their phone.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { EbillPage } from './EbillPage.tsx';
import '../styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root element missing from ebill.html');

createRoot(root).render(
  <StrictMode>
    <EbillPage orderId={new URLSearchParams(location.search).get('b') ?? ''} />
  </StrictMode>,
);
