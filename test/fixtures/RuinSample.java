package com.featheroff.sample;

import java.util.ArrayList;
import java.util.List;

/**
 * Крошечный фикстурный класс для самопроверки Ruin DE в CI: нужен настоящий .class,
 * который движок разбирает без ссылки на твои плагины. Покрывает поля, конструктор,
 * цикл, try/catch, switch, inner-класс и generics — ровно столько, чтобы было что сравнить.
 */
public final class RuinSample {

    public static final String BRAND = "Ruin";
    private static int created;

    private final String name;
    private final List<String> marks = new ArrayList<String>();
    private int ticks;

    public RuinSample(String name) {
        this.name = name;
        created++;
    }

    public String name() {
        return name;
    }

    public int ticks() {
        return ticks;
    }

    public String mark(int level) {
        switch (level) {
            case 0:
                return "pure";
            case 1:
                return "warm";
            default:
                return "hot";
        }
    }

    public long run(int times) {
        long sum = 0L;
        for (int i = 0; i < times; i++) {
            ticks++;
            sum += i * 3L;
        }
        return sum;
    }

    public boolean careful(Runnable job) {
        try {
            job.run();
            marks.add("ok");
            return true;
        } catch (RuntimeException ex) {
            marks.add("fail:" + ex.getMessage());
            return false;
        } finally {
            ticks++;
        }
    }

    public static int created() {
        return created;
    }

    public List<String> marks() {
        return marks;
    }

    /** Вложенный класс: проверка, что разбор не путает inner-классы. */
    public static class Box {
        private final int value;

        public Box(int value) {
            this.value = value;
        }

        public int value() {
            return value;
        }
    }
}
