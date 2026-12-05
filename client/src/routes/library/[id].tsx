import { useParams } from '@solidjs/router';
import LibraryBrowser from '../../components/LibraryBrowser';

export default function CloudLibraryRoute() {
  const params = useParams<{ id: string }>();
  return <LibraryBrowser libraryId={params.id} />;
}
