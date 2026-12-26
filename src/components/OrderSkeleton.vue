<template>
  <div class="animate-pulse space-y-4" aria-busy="true" aria-label="Загрузка данных заявки">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="h-8 w-52 rounded-lg bg-slate-200" />
      <div class="flex gap-2">
        <div class="h-7 w-40 rounded-full bg-slate-200" />
        <div class="h-7 w-32 rounded-full bg-slate-200" />
      </div>
    </div>

    <div class="h-20 rounded-xl border border-slate-200 bg-white p-5" />
    <div class="h-36 rounded-xl border border-slate-200 bg-white p-5" />

    <div class="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <div class="h-48 rounded-xl border border-slate-200 bg-white p-5" />
      <div class="h-48 rounded-xl border border-slate-200 bg-white p-5" />
    </div>

    <div class="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
      <div class="h-6 w-48 rounded bg-slate-200" />
      <div v-for="n in 4" :key="n" class="h-14 rounded-lg bg-slate-100" />
    </div>
  </div>
</template>
