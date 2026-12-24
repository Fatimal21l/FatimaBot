import Sidebar from './component/Sidebar/Sidebar';
import Main from './component/Main/Main';
import Auth from './component/Auth/Auth';
import { useAppContext } from './context/AppContext';

const App = () => {
  const { user, authReady } = useAppContext();

  // لين نعرف هل أنت مسجل دخول أو لا، ما نعرض شي (عشان ما تومض صفحة الدخول)
  if (!authReady) return null;

  // غير مسجل → صفحة الدخول. مسجل → التطبيق حقك مثل ما هو.
  if (!user) return <Auth />;

  return (
    <>
      <Sidebar />
      <Main />
    </>
  );
};

export default App;