import { createSignal, createContext, useContext, onMount } from 'solid-js';
import { api } from './api';
import { removePostDraft } from './utils/postDraft';

const AuthContext = createContext();

export function AuthProvider(props) {
  const [user, setUser] = createSignal(null);
  const [loading, setLoading] = createSignal(true);

  onMount(async () => {
    try {
      const userData = await api.getCurrentUser();
      setUser(userData);
    } catch {}
    setLoading(false);
  });

  // Sign-in returns a short profile; the session endpoint adds account standing.
  const adopt = async (basicUser) => {
    try {
      setUser(await api.getCurrentUser());
    } catch {
      setUser(basicUser);
    }
    return user();
  };

  const refresh = async () => {
    const viewer = user()?.id;
    try {
      const current = await api.getCurrentUser();
      if (user()?.id === viewer) setUser(current);
    } catch (error) {
      if (error.status === 401 && user()?.id === viewer) setUser(null);
    }
  };

  /** Resolves to null when the server also needs a second factor. */
  const login = async (email, password, code) => {
    setLoading(true);
    try {
      const data = await api.login(email, password, code);
      return data.two_factor_required ? null : await adopt(data.user);
    } catch (error) {
      console.error('Login failed:', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const register = async (username, email, password, bio) => {
    setLoading(true);
    try {
      const data = await api.register(username, email, password, bio);
      return await adopt(data.user);
    } catch (error) {
      console.error('Registration failed:', error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  // The interface stays signed in unless the server confirmed the end of the
  // session; pretending otherwise would leave it open on a shared device.
  const logout = async () => {
    const userId = user()?.id;
    try {
      await api.logout();
    } catch (error) {
      if (error.status !== 401) throw error;
    }
    removePostDraft(userId);
    setUser(null);
  };

  const value = {
    user,
    setUser,
    loading,
    login,
    register,
    logout,
    refresh,
    isAuthenticated: () => !!user(),
  };

  return (
    <AuthContext.Provider value={value}>
      {props.children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
