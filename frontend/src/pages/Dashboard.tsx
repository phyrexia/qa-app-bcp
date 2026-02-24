import { useEffect, useState } from 'react';
import { getSessions } from '../api';
import { Smartphone, CheckCircle, XCircle, Clock } from 'lucide-react';

export default function Dashboard() {
  const [sessions, setSessions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getSessions()
      .then(setSessions)
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, []);

  const total = sessions.length;
  const passed = sessions.filter((s) => s.status === 'passed').length;
  const failed = sessions.filter((s) => s.status === 'failed').length;
  const running = sessions.filter((s) => s.status === 'running').length;

  const cards = [
    { label: 'Total Sessions', value: total, icon: Smartphone, color: 'text-cyan-400' },
    { label: 'Passed', value: passed, icon: CheckCircle, color: 'text-green-400' },
    { label: 'Failed', value: failed, icon: XCircle, color: 'text-red-400' },
    { label: 'Running', value: running, icon: Clock, color: 'text-yellow-400' },
  ];

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Dashboard</h1>

      {loading ? (
        <p className="text-gray-500">Loading…</p>
      ) : (
        <>
          <div className="grid grid-cols-4 gap-4 mb-8">
            {cards.map((c) => (
              <div
                key={c.label}
                className="bg-gray-900 border border-gray-800 rounded-lg p-4 flex items-center gap-4"
              >
                <c.icon size={28} className={c.color} />
                <div>
                  <p className="text-xs text-gray-500 uppercase">{c.label}</p>
                  <p className="text-2xl font-bold">{c.value}</p>
                </div>
              </div>
            ))}
          </div>

          <h2 className="text-lg font-semibold mb-3">Recent Sessions</h2>
          {sessions.length === 0 ? (
            <p className="text-gray-500">No sessions yet. Go to App Testing to start one.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b border-gray-800">
                  <th className="pb-2">Package</th>
                  <th className="pb-2">Status</th>
                  <th className="pb-2">Flows</th>
                  <th className="pb-2">Created</th>
                </tr>
              </thead>
              <tbody>
                {sessions.slice(0, 10).map((s) => (
                  <tr key={s.id} className="border-b border-gray-800/50">
                    <td className="py-2 font-mono text-xs">{s.packageId}</td>
                    <td className="py-2">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-medium ${
                          s.status === 'passed'
                            ? 'bg-green-900/40 text-green-400'
                            : s.status === 'failed'
                            ? 'bg-red-900/40 text-red-400'
                            : 'bg-yellow-900/40 text-yellow-400'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="py-2">{s.flows?.length ?? 0}</td>
                    <td className="py-2 text-gray-500">
                      {new Date(s.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}