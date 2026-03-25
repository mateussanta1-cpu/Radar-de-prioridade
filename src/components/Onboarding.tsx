import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Facebook, RefreshCw, Plus, Search } from 'lucide-react';

interface AdAccount {
  id: string;
  name: string;
  account_id: string;
  account_status: number;
  currency: string;
  timezone_name: string;
}

interface OnboardingProps {
  onBack: () => void;
  onSuccess: () => void;
}

export default function Onboarding({ onBack, onSuccess }: OnboardingProps) {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [accounts, setAccounts] = useState<AdAccount[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      // Allow from same origin or AI Studio preview
      if (!event.origin.endsWith('.run.app') && !event.origin.includes('localhost')) {
        return;
      }
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        setIsAuthenticated(true);
        fetchAccounts();
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  const handleLogin = async () => {
    try {
      setLoading(true);
      const redirectUri = `${window.location.origin}/api/auth/callback`;
      const response = await fetch(`/api/auth/url?redirect_uri=${encodeURIComponent(redirectUri)}`);
      if (!response.ok) throw new Error('Failed to get auth URL');
      const { url } = await response.json();

      const authWindow = window.open(
        url,
        'oauth_popup',
        'width=600,height=700'
      );

      if (!authWindow) {
        alert('Por favor, permita popups para este site para conectar sua conta.');
        setLoading(false);
      }
    } catch (error) {
      console.error('OAuth error:', error);
      setLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      setLoading(true);
      const response = await fetch('/api/meta/adaccounts');
      if (!response.ok) throw new Error('Failed to fetch accounts');
      const data = await response.json();
      setAccounts(data);
    } catch (error) {
      console.error('Error fetching accounts:', error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -20 }}
      className="max-w-4xl mx-auto space-y-6"
    >
      <div className="flex items-center gap-4 mb-8">
        <button 
          onClick={onBack}
          className="p-2 hover:bg-slate-100 rounded-xl transition-all"
        >
          <ArrowLeft size={24} className="text-slate-600" />
        </button>
        <div>
          <h1 className="text-2xl font-black text-slate-800 tracking-tight">Conexão com Meta Ads</h1>
          <p className="text-slate-500">Conecte sua conta para disponibilizar as contas de anúncio no Radar</p>
        </div>
      </div>

      {!isAuthenticated ? (
        <div className="bg-white p-12 rounded-3xl border border-slate-200 shadow-sm text-center">
          <div className="w-20 h-20 bg-blue-50 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <Facebook size={40} className="text-blue-600" />
          </div>
          <h2 className="text-xl font-bold text-slate-800 mb-2">Conectar com Meta</h2>
          <p className="text-slate-500 mb-8 max-w-md mx-auto">
            Faça login com sua conta do Facebook para listar automaticamente as contas de anúncio às quais você tem acesso.
          </p>
          <button
            onClick={handleLogin}
            disabled={loading}
            className="px-8 py-4 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition-all flex items-center gap-3 mx-auto disabled:opacity-50"
          >
            {loading ? <RefreshCw size={20} className="animate-spin" /> : <Facebook size={20} />}
            Entrar com Facebook/Meta
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-lg font-bold text-slate-800">Contas de Anúncio Disponíveis</h2>
              <span className="px-3 py-1 bg-blue-50 text-blue-700 rounded-full text-sm font-bold">
                {accounts.length} contas
              </span>
            </div>

            {loading ? (
              <div className="flex justify-center py-12">
                <RefreshCw size={32} className="animate-spin text-slate-400" />
              </div>
            ) : (
              <div className="space-y-4">
                {accounts.map(account => (
                  <div key={account.id} className="border border-slate-200 rounded-2xl overflow-hidden bg-slate-50/50">
                    <div className="p-4 flex items-center gap-4">
                      <div className="w-10 h-10 bg-blue-100 rounded-xl flex items-center justify-center text-blue-600 font-bold">
                        {account.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1">
                        <h3 className="font-bold text-slate-800">{account.name}</h3>
                        <p className="text-sm text-slate-500 font-mono">ID: {account.id}</p>
                      </div>
                      <div className="text-right">
                        <span className={`px-2 py-1 rounded-md text-xs font-bold ${account.account_status === 1 ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                          {account.account_status === 1 ? 'Ativa' : 'Inativa'}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button
              onClick={onSuccess}
              className="px-8 py-4 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700 transition-all flex items-center gap-3"
            >
              <Check size={20} />
              Concluir e Voltar
            </button>
          </div>
        </div>
      )}
    </motion.div>
  );
}
