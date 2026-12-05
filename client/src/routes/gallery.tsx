import LibraryBrowser from '../components/LibraryBrowser';
import { LOCAL_LIBRARY_ID } from '../lib/templates-store';

export default function Gallery() {
  return <LibraryBrowser libraryId={LOCAL_LIBRARY_ID} />;
}
