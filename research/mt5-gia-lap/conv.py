"""Chạy trong thư mục này: python3 conv.py && clang++ -std=c++20 -O2 -fpermissive -I. run.cpp -o run && ./run 1"""
import re
s=open('../../marketplace-assets/AppDaoVang_PhienMy.mq5',encoding='utf-8-sig').read()
s=re.sub(r'^#property.*$','',s,flags=re.M).replace('#include <Trade/Trade.mqh>','#include "Trade/Trade.mqh"')
s=re.sub(r'\b(MqlRates|long|int|double)\s+((?:\w+\[\]\s*,\s*)*\w+\[\]);',lambda m:'Arr<%s> %s;'%(m[1],m[2].replace('[]','')),s)
protos=re.findall(r'^((?:int|long|bool|void|double|string|ulong)\s+\w+\((?:[^()]|\n)*\))\s*\n\s*\{',s,flags=re.M)
i=s.index('CTrade  g_trade;'); open('ea.inc','w').write(s[:i]+''.join(p+';\n' for p in protos)+s[i:])
