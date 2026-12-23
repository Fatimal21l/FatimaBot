import { useContext } from 'react';
import Sidebar from './component/Sidebar/Sidebar';
import Main from './component/Main/Main';
import Auth from './component/Auth/Auth';
import { Context } from './context/Context';

const App = () => {
  const { user, authReady } = useContext(Context);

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
