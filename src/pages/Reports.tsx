import { useState, useMemo, useRef, useEffect } from 'react';
import { MainLayout } from '@/components/layout/MainLayout';
import { ROUTES } from '@/lib/routes';
import { AppBreadcrumbs } from '@/components/navigation/AppBreadcrumbs';
import { useDashboardStats } from '@/hooks/useDashboardStats';
import { usePayments } from '@/hooks/usePayments';
import { useProperties } from '@/hooks/useProperties';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FileText, Users, TrendingUp, AlertTriangle, Loader2, Printer, Phone, Home, TrendingDown, Plus, Trash2, Wallet, Repeat, Power } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { format } from 'date-fns';
import { formatDate } from '@/lib/dates';
import {
  RadialBarChart,
  RadialBar,
  PolarAngleAxis,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip as RTooltip,
  ResponsiveContainer,
} from 'recharts';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useEffectiveLandlordId, useImpersonation, assertWritable } from '@/hooks/useImpersonation';
import { toast } from 'sonner';

// Lucide has no brand icons, so this is the WhatsApp glyph inlined.
const WhatsAppIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
  </svg>
);

const Reports = () => {
  const { payments } = usePayments();
  const { properties } = useProperties();
  const landlordId = useEffectiveLandlordId();
  const { viewOnly } = useImpersonation();
  const queryClient = useQueryClient();
  const currentMonth = format(new Date(), 'yyyy-MM');
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  // selectedMonth is seeded once from currentMonth at mount, so it goes stale
  // if a tab stays open across a month boundary. Re-sync on focus/interval,
  // same fix as src/pages/Dashboard.tsx, but only while not manually changed.
  const autoMonthRef = useRef(currentMonth);
  useEffect(() => {
    const syncMonth = () => {
      const now = format(new Date(), 'yyyy-MM');
      if (now === autoMonthRef.current) return;
      setSelectedMonth((prev) => (prev === autoMonthRef.current ? now : prev));
      autoMonthRef.current = now;
    };
    document.addEventListener('visibilitychange', syncMonth);
    const interval = setInterval(syncMonth, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', syncMonth);
      clearInterval(interval);
    };
  }, []);
  const [selectedProperty, setSelectedProperty] = useState<string>('all');
  const { data, isLoading } = useDashboardStats(selectedMonth);
  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [expenseForm, setExpenseForm] = useState({
    category: '',
    description: '',
    amount: '',
    expense_date: format(new Date(), 'yyyy-MM-dd'),
    property_id: 'none',
  });
  const [recurringDialogOpen, setRecurringDialogOpen] = useState(false);
  const [recurringForm, setRecurringForm] = useState({
    category: '',
    description: '',
    amount: '',
    day_of_month: '1',
    property_id: 'none',
  });

  // Expenses for the selected month
  const { data: expenses = [], isLoading: expensesLoading } = useQuery({
    queryKey: ['expenses', landlordId, selectedMonth],
    enabled: !!landlordId,
    queryFn: async () => {
      const anchor = new Date(`${selectedMonth}-01T00:00:00`);
      const from = format(new Date(anchor.getFullYear(), anchor.getMonth(), 1), 'yyyy-MM-dd');
      const to = format(new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0), 'yyyy-MM-dd');
      const { data, error } = await supabase
        .from('expenses')
        .select('*, properties(name)')
        .eq('landlord_id', landlordId!)
        .gte('expense_date', from)
        .lte('expense_date', to)
        .order('expense_date', { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  // Recurring expense templates (auto-applied to every month)
  const { data: recurringExpenses = [] } = useQuery({
    queryKey: ['recurring_expenses', landlordId],
    enabled: !!landlordId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('recurring_expenses')
        .select('*, properties(name)')
        .eq('landlord_id', landlordId!)
        .order('created_at', { ascending: true });
      if (error) throw error;
      return data || [];
    },
  });

  const addExpense = useMutation({
    mutationFn: async () => {
      assertWritable(viewOnly);
      if (!landlordId) throw new Error('Not signed in');
      const amt = Number(expenseForm.amount);
      if (!expenseForm.category.trim()) throw new Error('Category is required');
      if (!amt || amt <= 0) throw new Error('Enter a valid amount');
      const { error } = await supabase.from('expenses').insert({
        landlord_id: landlordId,
        category: expenseForm.category.trim(),
        description: expenseForm.description.trim() || null,
        amount: amt,
        expense_date: expenseForm.expense_date,
        property_id: expenseForm.property_id === 'none' ? null : expenseForm.property_id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Expense added');
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
      setExpenseDialogOpen(false);
      setExpenseForm({
        category: '',
        description: '',
        amount: '',
        expense_date: format(new Date(), 'yyyy-MM-dd'),
        property_id: 'none',
      });
    },
    onError: (e: Error) => toast.error(e.message || 'Failed to add expense'),
  });

  const deleteExpense = useMutation({
    mutationFn: async (id: string) => {
      assertWritable(viewOnly);
      const { error } = await supabase.from('expenses').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Expense deleted');
      queryClient.invalidateQueries({ queryKey: ['expenses'] });
    },
    onError: (e: Error) => toast.error(e.message || 'Failed to delete'),
  });

  const addRecurring = useMutation({
    mutationFn: async () => {
      assertWritable(viewOnly);
      if (!landlordId) throw new Error('Not signed in');
      const amt = Number(recurringForm.amount);
      const day = Number(recurringForm.day_of_month);
      if (!recurringForm.category.trim()) throw new Error('Category is required');
      if (!amt || amt <= 0) throw new Error('Enter a valid amount');
      if (!day || day < 1 || day > 28) throw new Error('Day must be between 1 and 28');
      const { error } = await supabase.from('recurring_expenses').insert({
        landlord_id: landlordId,
        category: recurringForm.category.trim(),
        description: recurringForm.description.trim() || null,
        amount: amt,
        day_of_month: day,
        property_id: recurringForm.property_id === 'none' ? null : recurringForm.property_id,
        active: true,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Recurring expense added');
      queryClient.invalidateQueries({ queryKey: ['recurring_expenses'] });
      setRecurringForm({ category: '', description: '', amount: '', day_of_month: '1', property_id: 'none' });
    },
    onError: (e: Error) => toast.error(e.message || 'Failed to add'),
  });

  const toggleRecurring = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      assertWritable(viewOnly);
      const { error } = await supabase.from('recurring_expenses').update({ active }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recurring_expenses'] }),
    onError: (e: Error) => toast.error(e.message || 'Failed to update'),
  });

  const deleteRecurring = useMutation({
    mutationFn: async (id: string) => {
      assertWritable(viewOnly);
      const { error } = await supabase.from('recurring_expenses').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success('Recurring expense removed');
      queryClient.invalidateQueries({ queryKey: ['recurring_expenses'] });
    },
    onError: (e: Error) => toast.error(e.message || 'Failed to delete'),
  });

  // Virtual expense rows generated from active recurring templates for the selected month
  const recurringVirtualForMonth = useMemo(() => {
    const anchor = new Date(`${selectedMonth}-01T00:00:00`);
    const year = anchor.getFullYear();
    const month = anchor.getMonth();
    return recurringExpenses
      .filter((r) => r.active)
      .filter((r) => {
        if (!r.start_month) return true;
        const start = new Date(r.start_month);
        return start <= new Date(year, month + 1, 0);
      })
      .map((r) => {
        const day = Math.min(Number(r.day_of_month) || 1, 28);
        return {
          id: `recurring-${r.id}-${selectedMonth}`,
          recurring_id: r.id,
          category: r.category,
          description: r.description,
          amount: Number(r.amount),
          expense_date: format(new Date(year, month, day), 'yyyy-MM-dd'),
          properties: r.properties,
          isRecurring: true,
        };
      });
  }, [recurringExpenses, selectedMonth]);

  const combinedExpenses = useMemo(
    () => [
      ...recurringVirtualForMonth,
      ...expenses.map((e) => ({ ...e, isRecurring: false })),
    ],
    [recurringVirtualForMonth, expenses]
  );

  const totalExpenses = useMemo(
    () => combinedExpenses.reduce((s, e) => s + Number(e.amount), 0),
    [combinedExpenses]
  );

  // Monthly collection totals across all months (general overview)
  const monthlyCollections = useMemo(() => {
    const map = new Map<string, number>([[currentMonth, 0]]);
    for (const p of payments) {
      const key = format(new Date(p.payment_date), 'yyyy-MM');
      map.set(key, (map.get(key) || 0) + Number(p.amount));
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([key, value]) => ({
        month: key,
        label: format(new Date(key + '-01'), 'MMM yyyy'),
        total: value,
      }));
  }, [payments, currentMonth]);

  const grandTotalCollection = useMemo(
    () => monthlyCollections.reduce((s, m) => s + m.total, 0),
    [monthlyCollections]
  );

  // Amount actually collected within selectedMonth (vs. stats.totalCollected,
  // which is cumulative since occupancy) — used by the Expenses tab, which is
  // explicitly scoped to "this month".
  const monthCollected = useMemo(
    () => monthlyCollections.find((m) => m.month === selectedMonth)?.total ?? 0,
    [monthlyCollections, selectedMonth]
  );

  const formatCurrency = (amount: number) =>
    new Intl.NumberFormat('en-KE', {
      style: 'currency',
      currency: 'KES',
      minimumFractionDigits: 0,
    }).format(amount);

  const allHouseBalances = data?.houseBalances || [];

  const houseBalances = useMemo(() => {
    if (selectedProperty === 'all') return allHouseBalances;
    if (selectedProperty === 'none') return allHouseBalances.filter(b => !b.propertyId);
    return allHouseBalances.filter(b => b.propertyId === selectedProperty);
  }, [allHouseBalances, selectedProperty]);

  const stats = useMemo(() => {
    const totalExpected = houseBalances.reduce((s, b) => s + b.expectedRent, 0);
    const totalCollected = houseBalances.reduce((s, b) => s + b.paidAmount, 0);
    const totalOutstanding = houseBalances.reduce((s, b) => s + b.balance, 0);
    return {
      totalHouses: houseBalances.length,
      totalExpected,
      totalCollected,
      totalOutstanding,
      paidHouses: houseBalances.filter(b => b.status === 'paid').length,
      partialHouses: houseBalances.filter(b => b.status === 'partial').length,
      unpaidHouses: houseBalances.filter(b => b.status === 'unpaid').length,
    };
  }, [houseBalances]);

  const unpaidTenants = useMemo(
    () => houseBalances.filter(b => b.status === 'unpaid' || b.status === 'partial'),
    [houseBalances]
  );

  const collectionRate = stats.totalExpected > 0
    ? Math.round((stats.totalCollected / stats.totalExpected) * 100)
    : 0;

  const monthOptions = useMemo(() => {
    const set = new Set<string>([currentMonth]);
    for (const p of payments) set.add(format(new Date(p.payment_date), 'yyyy-MM'));
    return Array.from(set)
      .sort((a, b) => b.localeCompare(a))
      .map((value) => ({ value, label: format(new Date(value + '-01'), 'MMMM yyyy') }));
  }, [payments, currentMonth]);

  const selectedPropertyName =
    selectedProperty === 'all'
      ? 'All Properties'
      : selectedProperty === 'none'
      ? 'Unassigned Houses'
      : properties.find(p => p.id === selectedProperty)?.name || 'Property';

  const buildDefaultersPdf = () => {
    // Plain "KES 1,234" — Intl's en-KE output uses a non-breaking space that jsPDF's built-in fonts can't render.
    const money = (n: number) => `KES ${Math.round(n).toLocaleString('en-US')}`;
    const showProperty = selectedProperty === 'all';
    const doc = new jsPDF({ orientation: 'landscape' });

    doc.setFontSize(16);
    doc.text('KODI PAP - Defaulters List', 14, 16);
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(`${selectedPropertyName} - ${format(new Date(`${selectedMonth}-01T00:00:00`), 'MMMM yyyy')} - Generated ${formatDate(new Date())}`, 14, 23);

    autoTable(doc, {
      startY: 29,
      head: [[
        'Tenant', 'House No.', ...(showProperty ? ['Property'] : []),
        'Phone', 'Expected', 'Paid', 'Outstanding', 'Total Outstanding', 'Status',
      ]],
      body: unpaidTenants.map((item) => [
        item.tenantName || 'Unassigned',
        item.houseNo,
        ...(showProperty ? [item.propertyName || '-'] : []),
        item.tenantPhone || '-',
        money(item.expectedRent),
        money(item.paidAmount),
        money(item.balance),
        money(item.totalOutstanding),
        item.status,
      ]),
      theme: 'striped',
      headStyles: { fillColor: [220, 53, 69] },
      styles: { fontSize: 9 },
    });

    const fileName = `defaulters-list-${selectedMonth}.pdf`;
    return { blob: doc.output('blob'), fileName };
  };

  // Phones/tablets open the native share sheet with the PDF attached. Desktop browsers can't hand a
  // file to WhatsApp, so there we download the PDF and open WhatsApp Web for the user to attach it.
  const shareDefaultersOnWhatsApp = async () => {
    const { blob, fileName } = buildDefaultersPdf();
    const file = new File([blob], fileName, { type: 'application/pdf' });
    const title = `Defaulters List - ${selectedPropertyName}`;

    // Desktop share sheets (e.g. macOS) rarely list WhatsApp, so only use the native sheet on phones/tablets.
    // iPadOS reports itself as a Mac, hence the touch-points check.
    const isMobile =
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

    if (isMobile && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title, text: title });
      } catch (e) {
        if ((e as Error).name !== 'AbortError') toast.error('Could not share the PDF');
      }
      return;
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    window.open(`https://wa.me/?text=${encodeURIComponent(title)}`, '_blank', 'noopener,noreferrer');
    toast.info('PDF downloaded — attach it in the WhatsApp chat');
  };

  if (isLoading) {
    return (
      <MainLayout seo={{ title: "Reports \u2014 KODI PAP", description: "Collection rate, defaulters and monthly rent reports.", path: ROUTES.REPORTS }}>
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </MainLayout>
    );
  }

  const hasData = houseBalances.length > 0;

  return (
    <MainLayout seo={{ title: "Reports \u2014 KODI PAP", description: "Collection rate, defaulters and monthly rent reports.", path: ROUTES.REPORTS }}>
      <div className="space-y-6">
        <AppBreadcrumbs />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Reports</h1>
            <p className="text-muted-foreground mt-1 text-sm md:text-base">
              Generate and export rent collection reports
            </p>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
            <Select value={selectedProperty} onValueChange={setSelectedProperty}>
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue placeholder="Select property" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Properties</SelectItem>
                {properties.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
                <SelectItem value="none">Unassigned Houses</SelectItem>
              </SelectContent>
            </Select>
            <Select value={selectedMonth} onValueChange={setSelectedMonth}>
              <SelectTrigger className="w-full sm:w-48">
                <SelectValue placeholder="Select month" />
              </SelectTrigger>
              <SelectContent>
                {monthOptions.map((m) => (
                  <SelectItem key={m.value} value={m.value}>
                    {m.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <p className="text-sm text-muted-foreground">
          Showing: <span className="font-medium text-foreground">{selectedPropertyName}</span>
        </p>

        {hasData && (
          <>
            {/* Graphic Overview */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Collection Rate Gauge */}
              <div className="stat-card relative overflow-hidden lg:col-span-1 bg-gradient-to-br from-primary/5 via-card to-card">
                <div className="absolute -top-12 -right-12 h-40 w-40 rounded-full bg-primary/10 blur-3xl" />
                <div className="relative">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="text-sm font-medium text-muted-foreground">Collection Rate</h3>
                    <TrendingUp className="h-4 w-4 text-primary" />
                  </div>
                  <div className="relative h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <RadialBarChart
                        innerRadius="75%"
                        outerRadius="100%"
                        data={[{ name: 'rate', value: collectionRate, fill: 'hsl(var(--primary))' }]}
                        startAngle={90}
                        endAngle={-270}
                      >
                        <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                        <RadialBar background={{ fill: 'hsl(var(--muted))' }} dataKey="value" cornerRadius={20} />
                      </RadialBarChart>
                    </ResponsiveContainer>
                    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                      <p className="text-5xl font-bold text-primary tabular-nums">{collectionRate}%</p>
                      <p className="text-xs text-muted-foreground mt-1">of expected rent</p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2 text-center">
                    <div className="p-2 rounded-lg bg-success/10">
                      <p className="text-xs text-muted-foreground">Collected</p>
                      <p className="text-sm font-semibold text-success">{formatCurrency(stats.totalCollected)}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-warning/10">
                      <p className="text-xs text-muted-foreground">Outstanding</p>
                      <p className="text-sm font-semibold text-warning">{formatCurrency(stats.totalOutstanding)}</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* House Status Donut */}
              <div className="stat-card lg:col-span-1">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-medium text-muted-foreground">Houses Breakdown</h3>
                  <Home className="h-4 w-4 text-muted-foreground" />
                </div>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={[
                          { name: 'Paid', value: stats.paidHouses, color: 'hsl(var(--success))' },
                          { name: 'Partial', value: stats.partialHouses, color: 'hsl(var(--warning))' },
                          { name: 'Unpaid', value: stats.unpaidHouses, color: 'hsl(var(--destructive))' },
                        ].filter(d => d.value > 0)}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={55}
                        outerRadius={85}
                        paddingAngle={2}
                        strokeWidth={0}
                      >
                        {[
                          'hsl(var(--success))',
                          'hsl(var(--warning))',
                          'hsl(var(--destructive))',
                        ].map((c, i) => (
                          <Cell key={i} fill={c} />
                        ))}
                      </Pie>
                      <RTooltip
                        contentStyle={{
                          background: 'hsl(var(--background))',
                          border: '1px solid hsl(var(--border))',
                          borderRadius: 8,
                          fontSize: 12,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-1 text-center">
                  <div>
                    <div className="flex items-center justify-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-success" />
                      <p className="text-xs text-muted-foreground">Paid</p>
                    </div>
                    <p className="text-lg font-bold text-success">{stats.paidHouses}</p>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-warning" />
                      <p className="text-xs text-muted-foreground">Partial</p>
                    </div>
                    <p className="text-lg font-bold text-warning">{stats.partialHouses}</p>
                  </div>
                  <div>
                    <div className="flex items-center justify-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-destructive" />
                      <p className="text-xs text-muted-foreground">Unpaid</p>
                    </div>
                    <p className="text-lg font-bold text-destructive">{stats.unpaidHouses}</p>
                  </div>
                </div>
              </div>

              {/* Top Defaulters */}
              <div className="stat-card lg:col-span-1">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-medium text-muted-foreground">Top Defaulters</h3>
                  <TrendingDown className="h-4 w-4 text-destructive" />
                </div>
                {unpaidTenants.length > 0 ? (
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={unpaidTenants
                          .slice()
                          .sort((a, b) => b.balance - a.balance)
                          .slice(0, 5)
                          .map(t => ({
                            name: t.tenantName ? t.tenantName.split(' ')[0] : `H${t.houseNo}`,
                            balance: t.balance,
                          }))}
                        layout="vertical"
                        margin={{ top: 4, right: 12, left: 4, bottom: 4 }}
                      >
                        <XAxis type="number" hide />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={70}
                          tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <RTooltip
                          cursor={{ fill: 'hsl(var(--muted) / 0.3)' }}
                          contentStyle={{
                            background: 'hsl(var(--background))',
                            border: '1px solid hsl(var(--border))',
                            borderRadius: 8,
                            fontSize: 12,
                          }}
                          formatter={(v: number) => formatCurrency(v)}
                        />
                        <Bar dataKey="balance" fill="hsl(var(--destructive))" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                ) : (
                  <div className="h-64 flex flex-col items-center justify-center text-center">
                    <div className="h-12 w-12 rounded-full bg-success/10 flex items-center justify-center mb-2">
                      <Users className="h-6 w-6 text-success" />
                    </div>
                    <p className="text-sm font-medium">All clear</p>
                    <p className="text-xs text-muted-foreground">No defaulters this month</p>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* Report Tabs */}
        <Tabs defaultValue="collection" className="space-y-6">
          <TabsList className="bg-muted/50 flex-wrap h-auto">
            <TabsTrigger value="collection">Monthly Collection</TabsTrigger>
            <TabsTrigger value="defaulters">Defaulters List</TabsTrigger>
            <TabsTrigger value="expenses">Expenses</TabsTrigger>
            <TabsTrigger value="overview">All-Months Overview</TabsTrigger>
          </TabsList>

          <TabsContent value="collection" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <h2 className="text-lg md:text-xl font-semibold">
                Collection Report — {format(new Date(selectedMonth + '-01'), 'MMMM yyyy')}
              </h2>
            </div>

            {hasData ? (
              <div className="stat-card p-0 overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="table-header">
                      <TableHead>House No.</TableHead>
                      {selectedProperty === 'all' && <TableHead>Property</TableHead>}
                      <TableHead>Total Expected</TableHead>
                      <TableHead>Paid Amount</TableHead>
                      <TableHead>Balance</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {houseBalances.map((b) => (
                      <TableRow key={b.houseId} className="hover:bg-muted/30">
                        <TableCell className="font-medium">{b.houseNo}</TableCell>
                        {selectedProperty === 'all' && (
                          <TableCell className="text-muted-foreground">
                            {b.propertyName || '-'}
                          </TableCell>
                        )}
                        <TableCell>{formatCurrency(b.expectedRent)}</TableCell>
                        <TableCell className="text-success font-medium">
                          {formatCurrency(b.paidAmount)}
                        </TableCell>
                        <TableCell className={b.balance > 0 ? 'text-destructive font-medium' : ''}>
                          {formatCurrency(b.balance)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={b.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="stat-card text-center py-12">
                <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium">No data yet</h3>
                <p className="text-muted-foreground">
                  Add houses and import payments to see the report
                </p>
              </div>
            )}

            {hasData && (
              <div className="stat-card">
                <h3 className="font-semibold mb-4">Summary</h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-2xl font-bold">{stats.totalHouses}</p>
                    <p className="text-sm text-muted-foreground">Total Houses</p>
                  </div>
                  <div className="p-4 rounded-lg bg-success/10">
                    <p className="text-2xl font-bold text-success">{stats.paidHouses}</p>
                    <p className="text-sm text-muted-foreground">Fully Paid</p>
                  </div>
                  <div className="p-4 rounded-lg bg-warning/10">
                    <p className="text-2xl font-bold text-warning">{stats.partialHouses}</p>
                    <p className="text-sm text-muted-foreground">Partial</p>
                  </div>
                  <div className="p-4 rounded-lg bg-destructive/10">
                    <p className="text-2xl font-bold text-destructive">{stats.unpaidHouses}</p>
                    <p className="text-sm text-muted-foreground">Unpaid</p>
                  </div>
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="defaulters" className="space-y-4">
            <div className="flex justify-between items-center">
              <h2 className="text-lg md:text-xl font-semibold">Defaulters List</h2>
              {unpaidTenants.length > 0 && (
                <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={shareDefaultersOnWhatsApp}
                  className="bg-[#25D366] hover:bg-[#1ebe5b] text-white"
                >
                  <WhatsAppIcon className="h-4 w-4" /> WhatsApp
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const win = window.open('', '_blank', 'width=900,height=700');
                    if (!win) return;
                    const rows = unpaidTenants.map(item => `
                      <tr>
                        <td>${item.tenantName || 'Unassigned'}</td>
                        <td>${item.houseNo}</td>
                        ${selectedProperty === 'all' ? `<td>${item.propertyName || '-'}</td>` : ''}
                        <td>${item.tenantPhone || '-'}</td>
                        <td>${formatCurrency(item.expectedRent)}</td>
                        <td>${formatCurrency(item.paidAmount)}</td>
                        <td style="color:#dc2626;font-weight:600">${formatCurrency(item.balance)}</td>
                        <td style="color:#dc2626;font-weight:600">${formatCurrency(item.totalOutstanding)}</td>
                        <td>${item.status}</td>
                      </tr>
                    `).join('');
                    win.document.write(`
                      <html><head><title>Defaulters List - ${selectedPropertyName}</title>
                      <style>
                        body{font-family:Arial,sans-serif;padding:24px;color:#0f172a}
                        h1{font-size:20px;margin:0 0 4px}
                        p{margin:0 0 16px;color:#64748b;font-size:13px}
                        table{width:100%;border-collapse:collapse;font-size:13px}
                        th,td{border:1px solid #e2e8f0;padding:8px 10px;text-align:left}
                        th{background:#f1f5f9;font-weight:600}
                      </style></head><body>
                      <h1>KODI PAP — Defaulters List</h1>
                      <p>${selectedPropertyName} — Printed ${formatDate(new Date())}</p>
                      <table>
                        <thead><tr>
                          <th>Tenant</th><th>House No.</th>
                          ${selectedProperty === 'all' ? '<th>Property</th>' : ''}
                          <th>Phone</th><th>Expected</th><th>Paid</th><th>Outstanding</th><th>Total Outstanding</th><th>Status</th>
                        </tr></thead>
                        <tbody>${rows}</tbody>
                      </table>
                      </body></html>
                    `);
                    win.document.close();
                    win.focus();
                    setTimeout(() => win.print(), 300);
                  }}
                >
                  <Printer className="h-4 w-4" /> Print
                </Button>
                </div>
              )}
            </div>

            {unpaidTenants.length > 0 ? (
              <div className="stat-card p-0 overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="table-header">
                      <TableHead>Tenant Name</TableHead>
                      <TableHead>House No.</TableHead>
                      {selectedProperty === 'all' && <TableHead>Property</TableHead>}
                      <TableHead>Phone</TableHead>
                      <TableHead>Expected</TableHead>
                      <TableHead>Paid</TableHead>
                      <TableHead>Outstanding</TableHead>
                      <TableHead>Total Outstanding</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {unpaidTenants.map((item) => (
                      <TableRow key={item.houseId} className="hover:bg-muted/30">
                        <TableCell className="font-medium">{item.tenantName || 'Unassigned'}</TableCell>
                        <TableCell>{item.houseNo}</TableCell>
                        {selectedProperty === 'all' && (
                          <TableCell className="text-muted-foreground">
                            {item.propertyName || '-'}
                          </TableCell>
                        )}
                        <TableCell>{item.tenantPhone || '-'}</TableCell>
                        <TableCell>{formatCurrency(item.expectedRent)}</TableCell>
                        <TableCell className="text-success">{formatCurrency(item.paidAmount)}</TableCell>
                        <TableCell className="text-destructive font-medium">
                          {formatCurrency(item.balance)}
                        </TableCell>
                        <TableCell className="text-destructive font-semibold">
                          {formatCurrency(item.totalOutstanding)}
                        </TableCell>
                        <TableCell>
                          <StatusBadge status={item.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="stat-card text-center py-12">
                <Users className="h-12 w-12 text-success mx-auto mb-4" />
                <h3 className="text-lg font-medium">No defaulters</h3>
                <p className="text-muted-foreground">All tenants are up to date</p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="expenses" className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <div>
                <h2 className="text-lg md:text-xl font-semibold">
                  Expenses — {format(new Date(selectedMonth + '-01'), 'MMMM yyyy')}
                </h2>
                <p className="text-sm text-muted-foreground">Track repairs, utilities and other monthly costs.</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setRecurringDialogOpen(true)}>
                  <Repeat className="h-4 w-4" /> Recurring
                </Button>
                <Button onClick={() => setExpenseDialogOpen(true)}>
                  <Plus className="h-4 w-4" /> Add Expense
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="stat-card">
                <p className="text-sm text-muted-foreground">Total Expenses</p>
                <p className="text-2xl font-bold text-destructive">{formatCurrency(totalExpenses)}</p>
                {recurringVirtualForMonth.length > 0 && (
                  <p className="text-xs text-muted-foreground mt-1">
                    Includes {recurringVirtualForMonth.length} recurring item{recurringVirtualForMonth.length > 1 ? 's' : ''}
                  </p>
                )}
              </div>
              <div className="stat-card">
                <p className="text-sm text-muted-foreground">Collected (this month)</p>
                <p className="text-2xl font-bold text-success">{formatCurrency(monthCollected)}</p>
              </div>
              <div className="stat-card">
                <p className="text-sm text-muted-foreground">Net Income</p>
                <p className={`text-2xl font-bold ${monthCollected - totalExpenses >= 0 ? 'text-success' : 'text-destructive'}`}>
                  {formatCurrency(monthCollected - totalExpenses)}
                </p>
              </div>
            </div>

            {expensesLoading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
            ) : combinedExpenses.length > 0 ? (
              <div className="stat-card p-0 overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="table-header">
                      <TableHead>Date</TableHead>
                      <TableHead>Category</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead>Property</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {combinedExpenses.map((e) => (
                      <TableRow key={e.id} className="hover:bg-muted/30">
                        <TableCell>{formatDate(e.expense_date)}</TableCell>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            {e.category}
                            {e.isRecurring && (
                              <Badge variant="secondary" className="gap-1 text-[10px]">
                                <Repeat className="h-3 w-3" /> Recurring
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-muted-foreground">{e.description || '-'}</TableCell>
                        <TableCell className="text-muted-foreground">{e.properties?.name || '-'}</TableCell>
                        <TableCell className="text-right font-medium text-destructive">
                          {formatCurrency(Number(e.amount))}
                        </TableCell>
                        <TableCell>
                          {e.isRecurring ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setRecurringDialogOpen(true)}
                              title="Manage recurring expenses"
                            >
                              Manage
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                if (confirm('Delete this expense?')) deleteExpense.mutate(e.id);
                              }}
                            >
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="stat-card text-center py-12">
                <Wallet className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium">No expenses recorded</h3>
                <p className="text-muted-foreground">Click "Add Expense" to log a cost, or "Recurring" to set up monthly fixed costs like a caretaker salary.</p>
              </div>
            )}
          </TabsContent>

          <TabsContent value="overview" className="space-y-4">
            <h2 className="text-lg md:text-xl font-semibold">All-Months Collection Overview</h2>
            <div className="stat-card">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm text-muted-foreground">Grand Total Collected (all time)</p>
                <p className="text-2xl font-bold text-success">{formatCurrency(grandTotalCollection)}</p>
              </div>
              {monthlyCollections.length > 0 ? (
                <>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={monthlyCollections} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                        <RTooltip
                          cursor={{ fill: 'hsl(var(--muted) / 0.3)' }}
                          contentStyle={{ background: 'hsl(var(--background))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }}
                          formatter={(v: number) => formatCurrency(v)}
                        />
                        <Bar dataKey="total" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-4 overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow className="table-header">
                          <TableHead>Month</TableHead>
                          <TableHead className="text-right">Total Collected</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {monthlyCollections.slice().reverse().map((m) => (
                          <TableRow key={m.month}>
                            <TableCell className="font-medium">{m.label}</TableCell>
                            <TableCell className="text-right text-success font-medium">{formatCurrency(m.total)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground py-6 text-center">No payments recorded yet.</p>
              )}
            </div>
          </TabsContent>
        </Tabs>

        <Dialog open={expenseDialogOpen} onOpenChange={setExpenseDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add Expense</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              <div>
                <Label>Category *</Label>
                <Input
                  placeholder="e.g. Repairs, Utilities, Cleaning"
                  value={expenseForm.category}
                  onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}
                />
              </div>
              <div>
                <Label>Amount (KES) *</Label>
                <Input
                  type="number"
                  min="0"
                  placeholder="0"
                  value={expenseForm.amount}
                  onChange={(e) => setExpenseForm({ ...expenseForm, amount: e.target.value })}
                />
              </div>
              <div>
                <Label>Date</Label>
                <Input
                  type="date"
                  value={expenseForm.expense_date}
                  onChange={(e) => setExpenseForm({ ...expenseForm, expense_date: e.target.value })}
                />
              </div>
              <div>
                <Label>Property (optional)</Label>
                <Select
                  value={expenseForm.property_id}
                  onValueChange={(v) => setExpenseForm({ ...expenseForm, property_id: v })}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">None</SelectItem>
                    {properties.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Description (optional)</Label>
                <Textarea
                  placeholder="Notes about this expense"
                  value={expenseForm.description}
                  onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setExpenseDialogOpen(false)}>Cancel</Button>
              <Button onClick={() => addExpense.mutate()} disabled={addExpense.isPending}>
                {addExpense.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Expense
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={recurringDialogOpen} onOpenChange={setRecurringDialogOpen}>
          <DialogContent className="max-w-2xl">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Repeat className="h-5 w-5" /> Recurring Monthly Expenses
              </DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Set fixed costs (e.g. caretaker salary) that should appear automatically in every month's report.
            </p>

            {/* Existing recurring list */}
            {recurringExpenses.length > 0 && (
              <div className="border rounded-lg overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="table-header">
                      <TableHead>Category</TableHead>
                      <TableHead>Day</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                      <TableHead>Active</TableHead>
                      <TableHead></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recurringExpenses.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell>
                          <div className="font-medium">{r.category}</div>
                          {r.description && <div className="text-xs text-muted-foreground">{r.description}</div>}
                        </TableCell>
                        <TableCell>{r.day_of_month}</TableCell>
                        <TableCell className="text-right font-medium">{formatCurrency(Number(r.amount))}</TableCell>
                        <TableCell>
                          <Switch
                            checked={!!r.active}
                            onCheckedChange={(v) => toggleRecurring.mutate({ id: r.id, active: v })}
                          />
                        </TableCell>
                        <TableCell>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              if (confirm('Remove this recurring expense?')) deleteRecurring.mutate(r.id);
                            }}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {/* Add new recurring */}
            <div className="border rounded-lg p-4 space-y-3 bg-muted/30">
              <h4 className="font-semibold text-sm">Add new recurring expense</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Category *</Label>
                  <Input
                    placeholder="e.g. Caretaker, Security, Garbage"
                    value={recurringForm.category}
                    onChange={(e) => setRecurringForm({ ...recurringForm, category: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Amount (KES) *</Label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="5000"
                    value={recurringForm.amount}
                    onChange={(e) => setRecurringForm({ ...recurringForm, amount: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Day of month (1–28)</Label>
                  <Input
                    type="number"
                    min="1"
                    max="28"
                    value={recurringForm.day_of_month}
                    onChange={(e) => setRecurringForm({ ...recurringForm, day_of_month: e.target.value })}
                  />
                </div>
                <div>
                  <Label>Property (optional)</Label>
                  <Select
                    value={recurringForm.property_id}
                    onValueChange={(v) => setRecurringForm({ ...recurringForm, property_id: v })}
                  >
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">None</SelectItem>
                      {properties.map((p) => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label>Description (optional)</Label>
                <Input
                  placeholder="Notes"
                  value={recurringForm.description}
                  onChange={(e) => setRecurringForm({ ...recurringForm, description: e.target.value })}
                />
              </div>
              <div className="flex justify-end">
                <Button onClick={() => addRecurring.mutate()} disabled={addRecurring.isPending}>
                  {addRecurring.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                  <Plus className="h-4 w-4" /> Add Recurring
                </Button>
              </div>
            </div>

            <DialogFooter>
              <Button variant="outline" onClick={() => setRecurringDialogOpen(false)}>Done</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      
      </div>
    </MainLayout>
  );
};

export default Reports;
