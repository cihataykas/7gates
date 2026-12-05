import Home from './page';

// Any other path shows the world (with a 404 status), not a redirect.
export default function NotFound() {
  return <Home />;
}
